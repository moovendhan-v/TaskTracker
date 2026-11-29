import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AddMemberRequest } from '@taskflow/shared-types';
import { queryKeys } from '@/lib/query-keys';
import { membersApi } from '../api/members.api';

export function useMembers(workspaceId: string) {
  return useQuery({ queryKey: queryKeys.members(workspaceId), queryFn: () => membersApi.list(workspaceId), staleTime: 60_000 });
}

/** Looks up a member's display name by user id; falls back for people who left. */
export function useMemberName(workspaceId: string) {
  const { data = [] } = useMembers(workspaceId);
  const names = new Map(data.map((member) => [member.userId, member.name]));
  return (userId: string | null) => (userId ? (names.get(userId) ?? 'Former member') : null);
}

const invitationsKey = (workspaceId: string) => [...queryKeys.members(workspaceId), 'invitations'] as const;

/** Open invitations into the workspace (people who don't have an account yet). */
export function useWorkspaceInvitations(workspaceId: string, enabled: boolean) {
  return useQuery({ queryKey: invitationsKey(workspaceId), queryFn: () => membersApi.invitations(workspaceId), enabled, staleTime: 30_000 });
}

export function useMemberMutations(workspaceId: string) {
  const queryClient = useQueryClient();
  // Also refreshes the invitations (their key starts with the members key).
  const invalidate = () => queryClient.invalidateQueries({ queryKey: queryKeys.members(workspaceId) });
  return {
    add: useMutation({ mutationFn: (body: AddMemberRequest) => membersApi.add(workspaceId, body), onSuccess: invalidate }),
    revokeInvitation: useMutation({ mutationFn: (invitationId: string) => membersApi.revokeInvitation(workspaceId, invitationId), onSuccess: invalidate }),
    resendInvitation: useMutation({ mutationFn: (invitationId: string) => membersApi.resendInvitation(workspaceId, invitationId), onSuccess: invalidate }),
    updateRole: useMutation({
      mutationFn: ({ userId, roleId }: { userId: string; roleId: string }) => membersApi.updateRole(workspaceId, userId, { roleId }),
      onSuccess: invalidate,
    }),
    remove: useMutation({ mutationFn: (userId: string) => membersApi.remove(workspaceId, userId), onSuccess: invalidate }),
    leave: useMutation({
      mutationFn: () => membersApi.leave(workspaceId),
      onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.workspaces }),
    }),
  };
}
