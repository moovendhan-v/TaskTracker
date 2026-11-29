import { Injectable } from '@nestjs/common';
import { HOLIDAYS_PER_YEAR_MAX, type CreateHolidayRequest, type HolidayResponse } from '@taskflow/shared-types';
import { AuditLogger } from '../../../../core/audit/audit-logger.port.js';
import { DomainError } from '../../../../core/domain/domain-error.js';
import type { Actor } from '../../../../core/http/types/authenticated-request.js';
import { HrScope } from '../../hr-scope.js';
import { HolidayRepository } from '../domain/holiday.repository.js';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A5: the organization's holiday calendar, shared by all its workspaces. Leave doesn't count these days. */
@Injectable()
export class HolidaysService {
  constructor(
    private readonly holidays: HolidayRepository,
    private readonly scope: HrScope,
    private readonly auditLogger: AuditLogger,
  ) {}

  async list(workspaceId: string, year: number): Promise<HolidayResponse[]> {
    return this.holidays.list(await this.scope.organizationOf(workspaceId), year);
  }

  /** The holiday dates in a range, for counting leave days. */
  async datesBetween(organizationId: string, from: string, to: string): Promise<string[]> {
    return this.holidays.datesBetween(organizationId, from, to);
  }

  async create(actor: Actor, workspaceId: string, request: CreateHolidayRequest): Promise<HolidayResponse> {
    const day = request.day.slice(0, 10);
    if (!ISO_DATE.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) throw DomainError.invalid('Dates must be yyyy-mm-dd');
    const name = request.name.trim();
    if (!name || name.length > 80) throw DomainError.invalid('Name the holiday (up to 80 characters)');
    const organizationId = await this.scope.organizationOf(workspaceId);
    if ((await this.holidays.countInYear(organizationId, Number(day.slice(0, 4)))) >= HOLIDAYS_PER_YEAR_MAX) {
      throw DomainError.invalid(`At most ${HOLIDAYS_PER_YEAR_MAX} holidays a year`);
    }
    const created = await this.holidays.create(organizationId, day, name);
    if (!created) throw DomainError.conflict('There is already a holiday on that day');
    await this.auditLogger.record(actor, { action: 'hr.holiday.create', targetType: 'holiday', targetId: created.id, workspaceId, metadata: { day, name } });
    return created;
  }

  async remove(actor: Actor, workspaceId: string, holidayId: string): Promise<HolidayResponse> {
    const removed = await this.holidays.delete(await this.scope.organizationOf(workspaceId), holidayId);
    if (!removed) throw DomainError.notFound('Holiday');
    await this.auditLogger.record(actor, { action: 'hr.holiday.delete', targetType: 'holiday', targetId: removed.id, workspaceId, metadata: { day: removed.day, name: removed.name } });
    return removed;
  }
}
