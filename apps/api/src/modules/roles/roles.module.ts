import { Module } from '@nestjs/common';
import { DepartmentRolesService } from './application/department-roles.service.js';
import { PoliciesService } from './application/policies.service.js';
import { RoleAccessService } from './application/role-access.service.js';
import { RolesService } from './application/roles.service.js';
import { DepartmentRoleRepository } from './domain/department-role.repository.js';
import { PolicyRepository } from './domain/policy.repository.js';
import { WorkspaceRoleRepository } from './domain/workspace-role.repository.js';
import { TypeOrmDepartmentRoleRepository } from './infrastructure/typeorm-department-role.repository.js';
import { TypeOrmPolicyRepository } from './infrastructure/typeorm-policy.repository.js';
import { TypeOrmWorkspaceRoleRepository } from './infrastructure/typeorm-workspace-role.repository.js';
import { DepartmentRolesResolver } from './presentation/graphql/department-roles.resolver.js';
import { PoliciesResolver } from './presentation/graphql/policies.resolver.js';
import { RolesResolver } from './presentation/graphql/roles.resolver.js';

@Module({
  providers: [
    RolesService,
    RoleAccessService,
    PoliciesService,
    DepartmentRolesService,
    RolesResolver,
    PoliciesResolver,
    DepartmentRolesResolver,
    { provide: WorkspaceRoleRepository, useClass: TypeOrmWorkspaceRoleRepository },
    { provide: PolicyRepository, useClass: TypeOrmPolicyRepository },
    { provide: DepartmentRoleRepository, useClass: TypeOrmDepartmentRoleRepository },
  ],
  exports: [RolesService, RoleAccessService],
})
export class RolesModule {}
