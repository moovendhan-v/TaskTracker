import { LogOutIcon, MailIcon, RotateCwIcon, UserMinusIcon, UsersIcon, XIcon } from 'lucide-react';
import { useNavigate } from '@tanstack/react-router';
import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { ErrorState } from '@/components/common/error-state';
import { FullPageSpinner } from '@/components/common/full-page-spinner';
import { PageHeader } from '@/components/common/page-header';
import { UserAvatar } from '@/components/common/user-avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/sonner';
import { useCurrentUser } from '@/core/auth/use-current-user';
import { formatLongDate } from '@/lib/dates';
import { getErrorMessage } from '@/lib/errors';
import { useRoles } from '@/modules/roles';
import { usePermissions } from '@/modules/workspaces';
import { AddMemberDialog } from '../components/add-member-dialog';
import { RoleSelect } from '../components/role-select';
import { useMemberMutations, useMembers, useWorkspaceInvitations } from '../hooks/use-members';

export function MembersPage({ workspaceId }: { workspaceId: string }) {
  const navigate = useNavigate();
  const members = useMembers(workspaceId);
  const { data: roles = [] } = useRoles(workspaceId);
  const { data: me } = useCurrentUser();
  const { can } = usePermissions(workspaceId);
  const mutations = useMemberMutations(workspaceId);
  const canManage = can('members.manage');
  const invitations = useWorkspaceInvitations(workspaceId, canManage);
  const pending = (invitations.data ?? []).filter((invitation) => invitation.state === 'open' || invitation.state === 'expired');
  const onError = (error: unknown) => toast.error(getErrorMessage(error));

  return (
    <div className="flex-1 overflow-y-auto">
      <PageHeader
        title="Members"
        description="People in this workspace and their roles."
        icon={<UsersIcon className="size-5 text-muted-foreground" />}
        actions={
          <>
            <ConfirmDialog
              trigger={
                <Button variant="outline" size="sm">
                  <LogOutIcon /> Leave
                </Button>
              }
              title="Leave this workspace?"
              description="You'll lose access until someone adds you again."
              confirmLabel="Leave workspace"
              onConfirm={() => mutations.leave.mutateAsync().then(() => navigate({ to: '/' }), onError)}
            />
            {canManage ? <AddMemberDialog workspaceId={workspaceId} roles={roles} /> : null}
          </>
        }
      />
      <div className="mx-auto max-w-4xl p-6">
        {members.isLoading ? <FullPageSpinner /> : null}
        {members.isError ? <ErrorState error={members.error} onRetry={() => void members.refetch()} /> : null}
        <ul className="divide-y rounded-xl border bg-card">
          {members.data?.map((member) => {
            const isMe = member.userId === me?.id;
            return (
              <li key={member.userId} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <UserAvatar name={member.name} className="size-9" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {member.name} {isMe ? <Badge variant="muted">You</Badge> : null}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {member.email} · joined {formatLongDate(member.joinedAt)}
                  </p>
                </div>
                {canManage && !isMe ? (
                  <>
                    <RoleSelect
                      roles={roles}
                      value={member.roleId}
                      onChange={(roleId) =>
                        mutations.updateRole.mutate(
                          { userId: member.userId, roleId },
                          { onSuccess: () => toast.success(`${member.name}’s role updated`), onError },
                        )
                      }
                    />
                    <ConfirmDialog
                      trigger={
                        <Button variant="ghost" size="icon-sm" aria-label={`Remove ${member.name}`}>
                          <UserMinusIcon />
                        </Button>
                      }
                      title={`Remove ${member.name}?`}
                      description="They'll lose access to this workspace."
                      confirmLabel="Remove"
                      onConfirm={() => mutations.remove.mutateAsync(member.userId).catch(onError)}
                    />
                  </>
                ) : (
                  <Badge variant="secondary">{member.roleName}</Badge>
                )}
              </li>
            );
          })}
        </ul>
        {canManage && pending.length > 0 ? (
          <section className="mt-6" aria-labelledby="pending-invitations">
            <h2 id="pending-invitations" className="mb-2 text-sm font-semibold">
              Invited
            </h2>
            <ul className="divide-y rounded-xl border bg-card">
              {pending.map((invitation) => (
                <li key={invitation.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <span className="flex size-9 items-center justify-center rounded-full bg-muted">
                    <MailIcon className="size-4 text-muted-foreground" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{invitation.email}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {invitation.workspaceRoleName ?? 'Member'}
                      {invitation.invitedByName ? ` · invited by ${invitation.invitedByName}` : ''}
                      {invitation.state === 'expired' ? ' · link expired' : ` · link works until ${formatLongDate(invitation.expiresAt)}`}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={mutations.resendInvitation.isPending}
                    onClick={() => mutations.resendInvitation.mutate(invitation.id, { onSuccess: () => toast.success(`Sent a new link to ${invitation.email}`), onError })}
                  >
                    <RotateCwIcon /> Resend
                  </Button>
                  <ConfirmDialog
                    trigger={
                      <Button variant="ghost" size="icon-sm" aria-label={`Cancel the invitation for ${invitation.email}`}>
                        <XIcon />
                      </Button>
                    }
                    title={`Cancel the invitation for ${invitation.email}?`}
                    description="Their link stops working."
                    confirmLabel="Cancel invitation"
                    onConfirm={() => mutations.revokeInvitation.mutateAsync(invitation.id).catch(onError)}
                  />
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </div>
  );
}
