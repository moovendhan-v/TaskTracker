import type { AdminUserQuery, AdminWorkspaceQuery, AuditLogQuery, UpdateAdminUserRequest } from '@taskflow/shared-types';
import {
  AdminAuditLogDocument,
  AdminCreateOrganizationDocument,
  AdminInvitationsDocument,
  AdminOrganizationsDocument,
  AdminUsersDocument,
  AdminWorkspacesDocument,
  ResendInvitationDocument,
  RevokeInvitationDocument,
  UpdateAdminUserDocument,
} from '@taskflow/sdk';
import { graphql } from '@/core/api/graphql-client';

export const adminApi = {
  users: async (query: AdminUserQuery) => (await graphql(AdminUsersDocument, query)).adminUsers,
  updateUser: async (userId: string, input: UpdateAdminUserRequest) =>
    (await graphql(UpdateAdminUserDocument, { userId, input })).updateAdminUser,
  workspaces: async (query: AdminWorkspaceQuery) => (await graphql(AdminWorkspacesDocument, query)).adminWorkspaces,
  organizations: async (search: string | null) => (await graphql(AdminOrganizationsDocument, { search })).adminOrganizations,
  createOrganization: async (name: string, ownerEmail: string) => (await graphql(AdminCreateOrganizationDocument, { name, ownerEmail })).adminCreateOrganization,
  invitations: async () => (await graphql(AdminInvitationsDocument, {})).adminInvitations,
  resendInvitation: async (invitationId: string) => (await graphql(ResendInvitationDocument, { invitationId })).resendInvitation,
  revokeInvitation: async (invitationId: string) => (await graphql(RevokeInvitationDocument, { invitationId })).revokeInvitation,
  auditLog: async (query: AuditLogQuery) => (await graphql(AdminAuditLogDocument, query)).adminAuditLog,
};
