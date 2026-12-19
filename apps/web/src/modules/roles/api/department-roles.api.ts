import { DepartmentRolesDocument, GrantDepartmentRoleDocument, RevokeDepartmentRoleDocument } from '@taskflow/sdk';
import { graphql } from '@/core/api/graphql-client';

export const departmentRolesApi = {
  list: async (workspaceId: string, departmentId: string) =>
    (await graphql(DepartmentRolesDocument, { workspaceId, departmentId })).departmentRoles,
  grant: async (workspaceId: string, departmentId: string, roleId: string) =>
    (await graphql(GrantDepartmentRoleDocument, { workspaceId, departmentId, roleId })).grantDepartmentRole,
  revoke: async (workspaceId: string, departmentId: string, roleId: string) =>
    (await graphql(RevokeDepartmentRoleDocument, { workspaceId, departmentId, roleId })).revokeDepartmentRole,
};
