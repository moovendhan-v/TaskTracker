import { Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentAccess } from '../../../../core/access/current-access.decorator.js';
import { RequirePermissions } from '../../../../core/access/require-permissions.decorator.js';
import { AgentTool } from '../../../../core/agent/agent-tool.decorator.js';
import { UuidArg, WorkspaceIdArg } from '../../../../core/graphql/args.js';
import { CurrentActor } from '../../../../core/http/decorators/current-actor.decorator.js';
import type { Actor, WorkspaceAccess } from '../../../../core/http/types/authenticated-request.js';
import { DepartmentRolesService } from '../../application/department-roles.service.js';
import { DepartmentRoleGql } from './department-role.types.js';

/**
 * Group-based access control: which workspace roles a department is granted. All of
 * it is role management, so it needs `roles.manage` and is never offered to AI agents.
 */
@Resolver(() => DepartmentRoleGql)
export class DepartmentRolesResolver {
  constructor(private readonly service: DepartmentRolesService) {}

  @Query(() => [DepartmentRoleGql], { description: 'Roles granted to a department (inherited by its members)' })
  @RequirePermissions('roles.manage')
  @AgentTool(false)
  departmentRoles(
    @WorkspaceIdArg() _workspaceId: string,
    @UuidArg('departmentId') departmentId: string,
    @CurrentAccess() access: WorkspaceAccess,
  ): Promise<DepartmentRoleGql[]> {
    return this.service.list(access.workspaceId, departmentId);
  }

  @Mutation(() => [DepartmentRoleGql], { description: 'Grant a role to a department' })
  @RequirePermissions('roles.manage')
  @AgentTool(false)
  grantDepartmentRole(
    @WorkspaceIdArg() _workspaceId: string,
    @UuidArg('departmentId') departmentId: string,
    @UuidArg('roleId') roleId: string,
    @CurrentActor() actor: Actor,
    @CurrentAccess() access: WorkspaceAccess,
  ): Promise<DepartmentRoleGql[]> {
    return this.service.grant(actor, access, departmentId, roleId);
  }

  @Mutation(() => [DepartmentRoleGql], { description: 'Revoke a role from a department' })
  @RequirePermissions('roles.manage')
  @AgentTool(false)
  revokeDepartmentRole(
    @WorkspaceIdArg() _workspaceId: string,
    @UuidArg('departmentId') departmentId: string,
    @UuidArg('roleId') roleId: string,
    @CurrentActor() actor: Actor,
    @CurrentAccess() access: WorkspaceAccess,
  ): Promise<DepartmentRoleGql[]> {
    return this.service.revoke(actor, access, departmentId, roleId);
  }
}
