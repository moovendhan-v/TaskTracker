import { Injectable } from '@nestjs/common';
import { AVAILABILITY_MAX_DAYS, type TeamAbsenceResponse } from '@taskflow/shared-types';
import type {
  CreateLeaveRequestRequest,
  DecideLeaveRequestRequest,
  LeaveBalanceResponse,
  LeaveRequestQuery,
  LeaveRequestResponse,
  Paginated,
} from '@taskflow/shared-types';
import { AuditLogger } from '../../../../core/audit/audit-logger.port.js';
import { domainEvent, type DomainEventFacts } from '../../../../core/events/domain-event.js';
import { EventBus } from '../../../../core/events/event-bus.port.js';
import { UnitOfWork } from '../../../../core/database/unit-of-work.port.js';
import { DomainError } from '../../../../core/domain/domain-error.js';
import { toPageRequest } from '../../../../core/domain/page-request.js';
import type { Actor, WorkspaceAccess } from '../../../../core/http/types/authenticated-request.js';
import { Clock } from '../../../../core/time/clock.port.js';
import { LeaveApprovalPolicy } from '../domain/leave-approval.policy.js';
import { LeaveBalanceRepository, type BalanceKey } from '../domain/leave-balance.repository.js';
import { leaveYear, type LeaveRequest, type LeaveRequestView } from '../domain/leave-request.js';
import { LeaveRequestPolicy } from '../domain/leave-request.policy.js';
import { LeaveRequestRepository } from '../domain/leave-request.repository.js';
import type { LeaveType } from '../domain/leave-type.js';
import { MembersService } from '../../../members/application/members.service.js';
import { HrScope } from '../../hr-scope.js';
import { HolidaysService } from './holidays.service.js';
import { LeaveTypesService } from './leave-types.service.js';
import { LeaveMapper } from './leave.mapper.js';

const MY_REQUESTS_LIMIT = 100;
/** Most absences one availability query returns. */
const AVAILABILITY_LIMIT = 1000;

@Injectable()
export class LeaveRequestsService {
  constructor(
    private readonly requests: LeaveRequestRepository,
    private readonly balances: LeaveBalanceRepository,
    private readonly leaveTypesService: LeaveTypesService,
    private readonly unitOfWork: UnitOfWork,
    private readonly auditLogger: AuditLogger,
    private readonly clock: Clock,
    private readonly eventBus: EventBus,
    private readonly scope: HrScope,
    private readonly holidays: HolidaysService,
    private readonly membersService: MembersService,
  ) {}

  /** A5: your time off across the organization, from any of its workspaces. */
  async mine(actor: Actor, workspaceId: string): Promise<LeaveRequestResponse[]> {
    const requests = await this.requests.listForUser(await this.scope.organizationOf(workspaceId), actor.userId, MY_REQUESTS_LIMIT);
    return requests.map(LeaveMapper.request);
  }

  /**
   * Approved leave in a date range, for capacity planning. Returns dates and people only;
   * the leave type, reason and notes stay private to the person and their approvers.
   */
  async teamAvailability(workspaceId: string, from: string, to: string): Promise<TeamAbsenceResponse[]> {
    const day = (value: string) => (/^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00Z`) : Number.NaN);
    const start = day(from);
    const end = day(to);
    if (Number.isNaN(start) || Number.isNaN(end)) throw DomainError.invalid('Dates must be yyyy-mm-dd');
    if (end < start) throw DomainError.invalid('The range must end on or after its start');
    if ((end - start) / 86_400_000 + 1 > AVAILABILITY_MAX_DAYS) throw DomainError.invalid(`At most ${AVAILABILITY_MAX_DAYS} days at a time`);
    return this.requests.approvedInRange(await this.scope.organizationOf(workspaceId), workspaceId, from, to, AVAILABILITY_LIMIT);
  }

  async queue(workspaceId: string, query: LeaveRequestQuery): Promise<Paginated<LeaveRequestResponse>> {
    const page = toPageRequest(query);
    const result = await this.requests.page(await this.scope.organizationOf(workspaceId), workspaceId, query.status, page);
    return { items: result.items.map(LeaveMapper.request), total: result.total, ...page };
  }

  /** Books time off. Types that don't need approval are approved at once, still within the allowance. */
  async request(actor: Actor, workspaceId: string, body: CreateLeaveRequestRequest): Promise<LeaveRequestResponse> {
    const organizationId = await this.scope.organizationOf(workspaceId);
    const created = await this.unitOfWork.run(async () => {
      const leaveType = await this.leaveTypesService.getInWorkspace(workspaceId, body.leaveTypeId);
      // A5: the organization's holidays don't count as days off.
      const holidays = await this.holidays.datesBetween(organizationId, body.startDate, body.endDate);
      const days = LeaveRequestPolicy.validateRange(body.startDate, body.endDate, holidays);
      LeaveRequestPolicy.assertNoOverlap(await this.requests.hasOverlap(organizationId, actor.userId, body.startDate, body.endDate));

      const key: BalanceKey = { organizationId, userId: actor.userId, leaveTypeId: leaveType.id, year: leaveYear(body.startDate) };
      const used = await this.balances.lockUsedDays(key);
      const pending = (await this.requests.pendingDaysByType(organizationId, actor.userId, key.year)).get(leaveType.id) ?? 0;
      LeaveApprovalPolicy.assertWithinAllowance(leaveType.annualAllowanceDays, used + pending, days);

      const autoApprove = !leaveType.requiresApproval;
      const request = await this.requests.create({
        organizationId,
        workspaceId,
        userId: actor.userId,
        leaveTypeId: leaveType.id,
        startDate: body.startDate,
        endDate: body.endDate,
        days,
        reason: body.reason?.trim() ?? '',
        status: autoApprove ? 'approved' : 'pending',
        ...(autoApprove && { decidedAt: this.clock.now(), decisionNote: 'Approved automatically' }),
      });
      if (autoApprove) await this.balances.addUsedDays(key, days);
      await this.announce('created', actor, workspaceId, request.id, {
        status: request.status,
        userId: actor.userId,
        title: leaveSubject(leaveType.name, body.startDate, body.endDate),
      });
      return request;
    });
    return LeaveMapper.request(await this.getView(workspaceId, created.id));
  }

  async decide(actor: Actor, access: WorkspaceAccess, requestId: string, body: DecideLeaveRequestRequest): Promise<LeaveRequestResponse> {
    await this.unitOfWork.run(async () => {
      const request = await this.getView(access.workspaceId, requestId);
      LeaveApprovalPolicy.assertCanDecide(request, actor.userId, access.permissions);
      // A5: approvers decide for the people of their workspace; the organization's owners and admins for anyone in it.
      if (!access.organizationRole && !access.viaPlatformRole && !(await this.membersService.isMember(access.workspaceId, request.userId))) {
        throw DomainError.notFound('Leave request');
      }

      if (body.decision === 'approved') {
        const leaveType = await this.leaveTypesService.getInWorkspace(access.workspaceId, request.leaveTypeId);
        await this.commitDays(request, leaveType);
      }
      await this.requests.save({
        ...toRequest(request),
        status: body.decision,
        decidedById: actor.userId,
        decidedAt: this.clock.now(),
        decisionNote: body.note?.trim() ?? '',
      });
      await this.auditLogger.record(actor, {
        action: `hr.leave.${body.decision}`,
        targetType: 'leave_request',
        targetId: request.id,
        workspaceId: access.workspaceId,
        metadata: { employee: request.userId, days: request.days, leaveType: request.leaveTypeName },
      });
      // In the approver's workspace: the requester is one of its people (checked above), so they hear of it there.
      await this.announce('updated', actor, access.workspaceId, request.id, {
        status: body.decision,
        userId: request.userId,
        title: leaveSubject(request.leaveTypeName, request.startDate, request.endDate),
      });
    });
    return LeaveMapper.request(await this.getView(access.workspaceId, requestId));
  }

  async cancel(actor: Actor, workspaceId: string, requestId: string): Promise<LeaveRequestResponse> {
    await this.unitOfWork.run(async () => {
      const request = await this.getView(workspaceId, requestId);
      LeaveApprovalPolicy.assertCanCancel(request, actor.userId, this.today());
      if (request.status === 'approved') {
        const key = this.keyFor(request);
        await this.balances.lockUsedDays(key);
        await this.balances.addUsedDays(key, -request.days);
        await this.auditLogger.record(actor, {
          action: 'hr.leave.cancel_approved',
          targetType: 'leave_request',
          targetId: request.id,
          workspaceId,
          metadata: { days: request.days },
        });
      }
      await this.requests.save({ ...toRequest(request), status: 'cancelled' });
      await this.announce('updated', actor, workspaceId, request.id, { status: 'cancelled', userId: request.userId });
    });
    return LeaveMapper.request(await this.getView(workspaceId, requestId));
  }

  async myBalances(actor: Actor, workspaceId: string, year: number): Promise<LeaveBalanceResponse[]> {
    // Sequential on purpose: an operation's queries share one transaction connection, which runs one query at a time.
    const organizationId = await this.scope.organizationOf(workspaceId);
    const types = await this.leaveTypesService.list(workspaceId);
    const used = await this.balances.usedDaysByType(organizationId, actor.userId, year);
    const pending = await this.requests.pendingDaysByType(organizationId, actor.userId, year);
    return types.map((type) => LeaveMapper.balance(type, year, used.get(type.id) ?? 0, pending.get(type.id) ?? 0));
  }

  /** Locks the balance row, checks the allowance and records the days, all in the caller's transaction. */
  private async commitDays(request: LeaveRequest, leaveType: LeaveType): Promise<void> {
    const key = this.keyFor(request);
    const used = await this.balances.lockUsedDays(key);
    LeaveApprovalPolicy.assertWithinAllowance(leaveType.annualAllowanceDays, used, request.days);
    await this.balances.addUsedDays(key, request.days);
  }

  private keyFor(request: LeaveRequest): BalanceKey {
    return { organizationId: request.organizationId, userId: request.userId, leaveTypeId: request.leaveTypeId, year: leaveYear(request.startDate) };
  }

  private today(): string {
    return this.clock.now().toISOString().slice(0, 10);
  }

  private async getView(workspaceId: string, requestId: string): Promise<LeaveRequestView> {
    const request = await this.requests.findInOrganization(await this.scope.organizationOf(workspaceId), requestId);
    if (!request) throw DomainError.notFound('Leave request');
    return request;
  }

  private announce(change: 'created' | 'updated', actor: Actor, workspaceId: string, requestId: string, facts: DomainEventFacts): Promise<void> {
    return this.eventBus.publish(domainEvent('leave_request', change, { workspaceId, entityId: requestId, actorId: actor.userId, facts }));
  }
}

function toRequest({ userName: _userName, leaveTypeName: _typeName, ...request }: LeaveRequestView): LeaveRequest {
  return request;
}

/** e.g. "Annual leave · 2026-11-13 to 2026-11-14", the subject of leave notifications. */
function leaveSubject(leaveTypeName: string, startDate: string, endDate: string): string {
  return startDate === endDate ? `${leaveTypeName} · ${startDate}` : `${leaveTypeName} · ${startDate} to ${endDate}`;
}
