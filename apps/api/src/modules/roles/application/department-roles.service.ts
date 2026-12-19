import { Injectable } from '@nestjs/common';
import { AuditLogger } from '../../../core/audit/audit-logger.port.js';
import { UnitOfWork } from '../../../core/database/unit-of-work.port.js';
import { DomainError } from '../../../core/domain/domain-error.js';
import { domainEvent } from '../../../core/events/domain-event.js';
import { EventBus } from '../../../core/events/event-bus.port.js';
import type { Actor, WorkspaceAccess } from '../../../core/http/types/authenticated-request.js';
import { DepartmentRoleRepository } from '../domain/department-role.repository.js';
import { RoleGrantPolicy } from '../domain/role-grant.policy.js';
import { RoleAccessService } from './role-access.service.js';
import { RolesService } from './roles.service.js';

/** One department→role grant, named for people. */
export interface DepartmentRoleView {
  departmentId: string;
  roleId: string;
  roleName: string;
  createdAt: Date;
}

/**
 * Group-based access control: granting a workspace role to a department so every
 * member of that department inherits it. Managing these grants needs `roles.manage`
 * (checked by the resolver) and, like handing a role to a person, the caller may
 * not grant a role with more access than they already hold (anti-escalation).
 */
@Injectable()
export class DepartmentRolesService {
  constructor(
    private readonly departmentRoles: DepartmentRoleRepository,
    private readonly rolesService: RolesService,
    private readonly roleAccess: RoleAccessService,
    private readonly unitOfWork: UnitOfWork,
    private readonly auditLogger: AuditLogger,
    private readonly eventBus: EventBus,
  ) {}

  /** The roles granted to a department, with their names. */
  async list(workspaceId: string, departmentId: string): Promise<DepartmentRoleView[]> {
    const [grants, roles] = await Promise.all([this.departmentRoles.listForDepartment(workspaceId, departmentId), this.rolesService.list(workspaceId)]);
    const names = new Map(roles.map((role) => [role.id, role.name]));
    return grants.map((grant) => ({ departmentId: grant.departmentId, roleId: grant.roleId, roleName: names.get(grant.roleId) ?? 'Unknown role', createdAt: grant.createdAt }));
  }

  async grant(actor: Actor, access: WorkspaceAccess, departmentId: string, roleId: string): Promise<DepartmentRoleView[]> {
    await this.unitOfWork.run(async () => {
      if (!(await this.departmentRoles.departmentExists(access.workspaceId, departmentId))) throw DomainError.notFound('Department');
      const role = await this.rolesService.getInWorkspace(access.workspaceId, roleId);
      await this.assertCanHandOut(access, role.id);

      await this.departmentRoles.grant({ workspaceId: access.workspaceId, departmentId, roleId: role.id, createdBy: actor.userId });
      await this.auditLogger.record(actor, {
        action: 'department.role_grant',
        targetType: 'department',
        targetId: departmentId,
        workspaceId: access.workspaceId,
        metadata: { roleId: role.id, roleName: role.name },
      });
      await this.announce(actor, access.workspaceId, role.id);
    });
    return this.list(access.workspaceId, departmentId);
  }

  async revoke(actor: Actor, access: WorkspaceAccess, departmentId: string, roleId: string): Promise<DepartmentRoleView[]> {
    await this.unitOfWork.run(async () => {
      await this.departmentRoles.revoke(access.workspaceId, departmentId, roleId);
      await this.auditLogger.record(actor, {
        action: 'department.role_revoke',
        targetType: 'department',
        targetId: departmentId,
        workspaceId: access.workspaceId,
        metadata: { roleId },
      });
      await this.announce(actor, access.workspaceId, roleId);
    });
    return this.list(access.workspaceId, departmentId);
  }

  /** A role grant changes what its department's members may do: drop the access cache for the role. */
  private announce(actor: Actor, workspaceId: string, roleId: string): Promise<void> {
    return this.eventBus.publish(domainEvent('role', 'updated', { workspaceId, entityId: roleId, actorId: actor.userId }));
  }

  /** The caller may only grant a role whose access they already hold in full (no escalation). */
  private async assertCanHandOut(access: WorkspaceAccess, roleId: string): Promise<void> {
    const role = await this.roleAccess.forRole(access.workspaceId, roleId);
    RoleGrantPolicy.assertCanHandOutAccess(access, role ?? { permissions: [], readableFields: [], spaceRules: [] });
  }
}
