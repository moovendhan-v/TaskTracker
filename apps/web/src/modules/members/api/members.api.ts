import type { AddMemberRequest, UpdateMemberRoleRequest } from '@taskflow/shared-types';
import {
  InviteMemberDocument,
  LeaveWorkspaceDocument,
  MembersDocument,
  RemoveMemberDocument,
  ResendWorkspaceInvitationDocument,
  RevokeWorkspaceInvitationDocument,
  UpdateMemberRoleDocument,
  WorkspaceInvitationsDocument,
} from '@taskflow/sdk';
import { graphql } from '@/core/api/graphql-client';

export const membersApi = {
  list: async (workspaceId: string) => (await graphql(MembersDocument, { workspaceId })).members,
  /** A5: adds someone who has an account, or emails them an invitation to create one (same answer either way). */
  add: async (workspaceId: string, { email, roleId }: AddMemberRequest) => (await graphql(InviteMemberDocument, { workspaceId, email, roleId })).inviteMember,
  invitations: async (workspaceId: string) => (await graphql(WorkspaceInvitationsDocument, { workspaceId })).workspaceInvitations,
  revokeInvitation: async (workspaceId: string, invitationId: string) =>
    (await graphql(RevokeWorkspaceInvitationDocument, { workspaceId, invitationId })).revokeWorkspaceInvitation,
  resendInvitation: async (workspaceId: string, invitationId: string) =>
    (await graphql(ResendWorkspaceInvitationDocument, { workspaceId, invitationId })).resendWorkspaceInvitation,
  updateRole: async (workspaceId: string, userId: string, { roleId }: UpdateMemberRoleRequest) =>
    (await graphql(UpdateMemberRoleDocument, { workspaceId, userId, roleId })).updateMemberRole,
  remove: async (workspaceId: string, userId: string) => (await graphql(RemoveMemberDocument, { workspaceId, userId })).removeMember,
  leave: async (workspaceId: string) => (await graphql(LeaveWorkspaceDocument, { workspaceId })).leaveWorkspace,
};
