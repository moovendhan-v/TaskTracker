import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { canManageOrg, ORG_NAME_MAX, ORG_ROLES, TWO_STEP_REQUIREMENTS, type OrgRole, type TwoStepRequirement } from '@taskflow/shared-types';
import { ArrowRightIcon, Building2Icon, PlusIcon, ShieldCheckIcon, ShieldOffIcon, Trash2Icon, UserPlusIcon } from 'lucide-react';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { PageHeader } from '@/components/common/page-header';
import { UserAvatar } from '@/components/common/user-avatar';
import { notify } from '@/components/kit/notify';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useCurrentUser } from '@/core/auth/use-current-user';
import { cn } from '@/lib/cn';
import { queryKeys } from '@/lib/query-keys';
import { workspacesApi } from '@/modules/workspaces';
import { timeAgo } from '@/lib/relative-time';
import { organizationKeys, organizationsApi } from '../api/organizations.api';
import { SsoCard } from '../components/sso-card';
import { describeActivity, ROLE_LABEL, TWO_STEP_LABEL } from '../lib/labels';

type Tab = 'workspaces' | 'people' | 'security' | 'activity';
const SELECT = 'h-9 rounded-md border bg-background px-2 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';

/**
 * One organization (A3): its workspaces (by name; being in the organization doesn't let you
 * into them), its people and their roles, the two-step rule for all its workspaces, and
 * what happened. Members see; owners and admins run it.
 */
export function OrganizationPage({ workspaceId, organizationId }: { workspaceId?: string; organizationId: string }) {
  const organization = useQuery({ queryKey: organizationKeys.one(organizationId), queryFn: () => organizationsApi.get(organizationId) });
  const [tab, setTab] = useState<Tab>('workspaces');
  const org = organization.data;
  if (organization.isError) {
    return <p className="p-6 text-sm text-muted-foreground">This organization doesn’t exist, or you’re not in it.</p>;
  }
  if (!org) return null;
  const manage = canManageOrg(org.role);
  const tabs: [Tab, string][] = [
    ['workspaces', 'Workspaces'],
    ['people', 'People'],
    ...(manage ? ([['security', 'Security'], ['activity', 'Activity']] as [Tab, string][]) : []),
  ];

  return (
    <div className="flex-1 overflow-y-auto">
      <PageHeader title={org.name} description={`You’re ${ROLE_LABEL[org.role].toLowerCase()} · ${TWO_STEP_LABEL[org.twoStepRequired]} two-step`} icon={<Building2Icon className="size-5 text-muted-foreground" />} />
      <div className="mx-auto grid max-w-3xl grid-cols-[minmax(0,1fr)] gap-4 p-4 md:p-6">
        <div role="tablist" aria-label="Organization" className="flex gap-1 border-b">
          {tabs.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={cn('-mb-px border-b-2 px-3 py-2 text-sm transition-colors', tab === key ? 'border-primary font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}
            >
              {label}
            </button>
          ))}
        </div>
        <div role="tabpanel" className="animate-in fade-in-0">
          {tab === 'workspaces' ? <WorkspacesTab organizationId={organizationId} manage={manage} /> : null}
          {tab === 'people' ? <PeopleTab organizationId={organizationId} myRole={org.role} workspaceId={workspaceId} /> : null}
          {tab === 'security' && manage ? <SecurityTab organizationId={organizationId} name={org.name} current={org.twoStepRequired} isOwner={org.role === 'owner'} workspaceId={workspaceId} /> : null}
          {tab === 'activity' && manage ? <ActivityTab organizationId={organizationId} /> : null}
        </div>
      </div>
    </div>
  );
}

/**
 * The organization's workspaces (A5: every workspace is in one). Owners and admins run all of
 * them, so each opens; they also start new ones here. Members see the list by name only.
 */
function WorkspacesTab({ organizationId, manage }: { organizationId: string; manage: boolean }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const workspaces = useQuery({ queryKey: organizationKeys.workspaces(organizationId), queryFn: () => organizationsApi.workspaces(organizationId) });
  const [name, setName] = useState('');
  const create = useMutation({
    mutationFn: () => workspacesApi.create({ name: name.trim(), organizationId }),
    onSuccess: (workspace) => {
      setName('');
      void queryClient.invalidateQueries({ queryKey: organizationKeys.workspaces(organizationId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.workspaces });
      void navigate({ to: '/w/$workspaceId', params: { workspaceId: workspace.id } });
    },
    onError: (error) => notify.error(error),
  });
  const list = workspaces.data ?? [];
  return (
    <div className="grid gap-3">
      {list.length ? (
        <ul aria-label="Workspaces in this organization" className="grid gap-2 sm:grid-cols-2">
          {list.map((workspace) => (
            <li key={workspace.id}>
              {manage ? (
                <Link
                  to="/w/$workspaceId"
                  params={{ workspaceId: workspace.id }}
                  className="flex items-center gap-3 rounded-xl border bg-card px-3 py-2.5 text-sm transition-colors hover:bg-accent"
                >
                  <span aria-hidden className="size-3 rounded-full" style={{ backgroundColor: workspace.color }} />
                  <span className="truncate font-medium">{workspace.name}</span>
                  <ArrowRightIcon className="ml-auto size-4 text-muted-foreground" />
                </Link>
              ) : (
                <span className="flex items-center gap-3 rounded-xl border bg-card px-3 py-2.5 text-sm">
                  <span aria-hidden className="size-3 rounded-full" style={{ backgroundColor: workspace.color }} />
                  <span className="truncate font-medium">{workspace.name}</span>
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : workspaces.isLoading ? null : (
        <p className="text-sm text-muted-foreground">No workspaces yet.</p>
      )}
      {manage ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (name.trim()) create.mutate();
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="org-new-workspace">New workspace</Label>
            <Input id="org-new-workspace" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} placeholder="Marketing" className="w-64" />
          </div>
          <Button type="submit" disabled={!name.trim() || create.isPending}>
            <PlusIcon /> Create
          </Button>
        </form>
      ) : null}
      <p className="text-xs text-muted-foreground">
        {manage
          ? 'As an owner or admin of the organization, you run all its workspaces, even ones you aren’t a member of (what you change there is recorded).'
          : 'Being in the organization doesn’t let anyone into its workspaces: their admins add people.'}
      </p>
    </div>
  );
}

function PeopleTab({ organizationId, myRole, workspaceId }: { organizationId: string; myRole: OrgRole; workspaceId?: string }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const key = organizationKeys.members(organizationId);
  const members = useQuery({ queryKey: key, queryFn: () => organizationsApi.members(organizationId) });
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<OrgRole>('member');
  const manage = canManageOrg(myRole);
  const update = (list: Awaited<ReturnType<typeof organizationsApi.members>>) => queryClient.setQueryData(key, list);
  // A5: people join from an invitation email (accounts are invite-only), even with an account.
  const invitationsKey = [...key, 'invitations'] as const;
  const invitations = useQuery({ queryKey: invitationsKey, queryFn: () => organizationsApi.invitations(organizationId), enabled: manage });
  const refreshInvitations = () => queryClient.invalidateQueries({ queryKey: invitationsKey });
  const add = useMutation({
    mutationFn: () => organizationsApi.invite(organizationId, email.trim(), role),
    onSuccess: (invitation) => {
      setEmail('');
      notify.success(`Invitation sent to ${invitation.email}`);
      void refreshInvitations();
    },
    onError: (error) => notify.error(error),
  });
  const resend = useMutation({
    mutationFn: (invitationId: string) => organizationsApi.resendInvitation(invitationId),
    onSuccess: (invitation) => {
      notify.success(`Sent a new link to ${invitation.email}`);
      void refreshInvitations();
    },
    onError: (error) => notify.error(error),
  });
  const revoke = useMutation({
    mutationFn: (invitationId: string) => organizationsApi.revokeInvitation(invitationId),
    onSuccess: () => void refreshInvitations(),
    onError: (error) => notify.error(error),
  });
  const pending = (invitations.data ?? []).filter((invitation) => invitation.state === 'open' || invitation.state === 'expired');
  const changeRole = useMutation({
    mutationFn: ({ userId, next }: { userId: string; next: OrgRole }) => organizationsApi.setRole(organizationId, userId, next),
    onSuccess: update,
    onError: (error) => notify.error(error),
  });
  const remove = useMutation({
    mutationFn: (userId: string) => organizationsApi.removeMember(organizationId, userId),
    onSuccess: (list, userId) => {
      update(list);
      if (list.length === 0 || !list.some((member) => member.userId === userId)) notify.success('Removed');
    },
    onError: (error) => notify.error(error),
  });
  const leave = useMutation({
    mutationFn: (userId: string) => organizationsApi.removeMember(organizationId, userId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: organizationKeys.all });
      void (workspaceId ? navigate({ to: '/w/$workspaceId/organizations', params: { workspaceId } }) : navigate({ to: '/' }));
    },
    onError: (error) => notify.error(error),
  });
  // Admins pick admin or member; owners can also make owners.
  const assignable = ORG_ROLES.filter((option) => option !== 'owner' || myRole === 'owner');
  const list = members.data ?? [];

  return (
    <div className="grid gap-4">
      <ul aria-label="People in this organization" className="divide-y rounded-xl border bg-card">
        {list.map((member) => {
          const canChange = manage && (member.role !== 'owner' || myRole === 'owner');
          return (
            <li key={member.userId} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
              <UserAvatar name={member.name} className="size-7 text-[10px]" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{member.name}</span>
                <span className="block truncate text-xs text-muted-foreground">{member.email}</span>
              </span>
              <span className={cn('inline-flex items-center gap-1 text-xs', member.hasTwoStep ? 'text-good' : 'text-muted-foreground')} title={member.hasTwoStep ? 'Has two-step sign-in' : 'No two-step sign-in'}>
                {member.hasTwoStep ? <ShieldCheckIcon className="size-3.5" /> : <ShieldOffIcon className="size-3.5" />}
                <span className="sr-only">{member.hasTwoStep ? 'Has two-step sign-in' : 'No two-step sign-in'}</span>
              </span>
              {canChange ? (
                <select
                  aria-label={`Role of ${member.name}`}
                  value={member.role}
                  disabled={changeRole.isPending}
                  onChange={(event) => changeRole.mutate({ userId: member.userId, next: event.target.value as OrgRole })}
                  className={SELECT}
                >
                  {assignable.map((option) => (
                    <option key={option} value={option}>
                      {ROLE_LABEL[option]}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="text-xs text-muted-foreground">{ROLE_LABEL[member.role]}</span>
              )}
              {canChange ? (
                <Button size="icon-sm" variant="ghost" aria-label={`Remove ${member.name}`} disabled={remove.isPending} onClick={() => remove.mutate(member.userId)}>
                  <Trash2Icon />
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {manage ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (email.trim()) add.mutate();
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="org-member-email">Invite by email</Label>
            <Input id="org-member-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@company.com" className="w-64" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="org-member-role">As</Label>
            <select id="org-member-role" value={role} onChange={(event) => setRole(event.target.value as OrgRole)} className={SELECT}>
              {assignable.map((option) => (
                <option key={option} value={option}>
                  {ROLE_LABEL[option]}
                </option>
              ))}
            </select>
          </div>
          <Button type="submit" disabled={!email.trim() || add.isPending}>
            <UserPlusIcon /> Invite
          </Button>
        </form>
      ) : null}
      {manage && pending.length > 0 ? (
        <ul aria-label="Invited" className="divide-y rounded-xl border bg-card">
          {pending.map((invitation) => (
            <li key={invitation.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{invitation.email}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  Invited as {ROLE_LABEL[invitation.organizationRole as OrgRole] ?? invitation.organizationRole}
                  {invitation.state === 'expired' ? ' · link expired' : ''}
                </span>
              </span>
              <Button size="sm" variant="ghost" disabled={resend.isPending} onClick={() => resend.mutate(invitation.id)}>
                Resend
              </Button>
              <Button size="icon-sm" variant="ghost" aria-label={`Cancel the invitation for ${invitation.email}`} disabled={revoke.isPending} onClick={() => revoke.mutate(invitation.id)}>
                <Trash2Icon />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <LeaveButton onLeave={(userId) => leave.mutate(userId)} />
    </div>
  );
}

/** Anyone can leave; an organization's last owner has to hand over first (the server says so). */
function LeaveButton({ onLeave }: { onLeave: (userId: string) => void }) {
  const { data: me } = useCurrentUser();
  if (!me) return null;
  return (
    <div>
      <ConfirmDialog
        trigger={
          <Button variant="ghost" size="sm" className="text-muted-foreground">
            Leave the organization
          </Button>
        }
        title="Leave the organization?"
        description="You keep your workspaces; you just stop seeing this organization. Someone in it can add you back."
        confirmLabel="Leave"
        onConfirm={() => onLeave(me.id)}
      />
    </div>
  );
}

function SecurityTab({ organizationId, name, current, isOwner, workspaceId }: { organizationId: string; name: string; current: TwoStepRequirement; isOwner: boolean; workspaceId?: string }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [picked, setPicked] = useState<TwoStepRequirement | null>(null);
  const [newName, setNewName] = useState(name);
  const value = picked ?? current;
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: organizationKeys.all });
    void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
  };
  const save = useMutation({
    mutationFn: () => organizationsApi.setTwoStep(organizationId, value),
    onSuccess: () => {
      setPicked(null);
      refresh();
      notify.success('Saved');
    },
    onError: (error) => notify.error(error),
  });
  const rename = useMutation({
    mutationFn: () => organizationsApi.rename(organizationId, newName),
    onSuccess: () => {
      refresh();
      notify.success('Renamed');
    },
    onError: (error) => notify.error(error),
  });
  const remove = useMutation({
    mutationFn: () => organizationsApi.remove(organizationId),
    onSuccess: () => {
      refresh();
      void (workspaceId ? navigate({ to: '/w/$workspaceId/organizations', params: { workspaceId } }) : navigate({ to: '/' }));
    },
    onError: (error) => notify.error(error),
  });

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheckIcon className="size-4 text-muted-foreground" /> Two-step sign-in in all workspaces
          </CardTitle>
          <CardDescription>Applies in every workspace of the organization, on top of each workspace’s own rule; the stricter one counts.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="org-two-step">Require it of</Label>
            <select id="org-two-step" value={value} onChange={(event) => setPicked(event.target.value as TwoStepRequirement)} className={SELECT}>
              {TWO_STEP_REQUIREMENTS.map((option) => (
                <option key={option} value={option}>
                  {TWO_STEP_LABEL[option]}
                </option>
              ))}
            </select>
          </div>
          <Button disabled={value === current || save.isPending} onClick={() => save.mutate()}>
            Save
          </Button>
        </CardContent>
      </Card>
      <SsoCard organizationId={organizationId} isOwner={isOwner} />
      <Card>
        <CardHeader>
          <CardTitle>Name</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (newName.trim() && newName.trim() !== name) rename.mutate();
            }}
          >
            <Input aria-label="Organization name" value={newName} maxLength={ORG_NAME_MAX} onChange={(event) => setNewName(event.target.value)} className="w-64" />
            <Button type="submit" variant="outline" disabled={!newName.trim() || newName.trim() === name || rename.isPending}>
              Rename
            </Button>
          </form>
        </CardContent>
      </Card>
      {isOwner ? (
        <Card className="border-destructive/40">
          <CardHeader>
            <CardTitle className="text-destructive">Delete organization</CardTitle>
            <CardDescription>Its workspaces stay as they are, on their own; their organization-wide rules stop applying.</CardDescription>
          </CardHeader>
          <CardContent>
            <ConfirmDialog
              trigger={
                <Button variant="destructive">
                  <Trash2Icon /> Delete organization
                </Button>
              }
              title={`Delete ${name}?`}
              description="Members lose it from their list. Workspaces are kept."
              confirmLabel="Delete"
              onConfirm={() => remove.mutateAsync()}
            />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function ActivityTab({ organizationId }: { organizationId: string }) {
  const activity = useQuery({ queryKey: organizationKeys.activity(organizationId), queryFn: () => organizationsApi.activity(organizationId) });
  const list = activity.data ?? [];
  if (!list.length) return activity.isLoading ? null : <p className="text-sm text-muted-foreground">Nothing yet.</p>;
  return (
    <ol aria-label="Organization activity" className="grid gap-2">
      {list.map((entry) => (
        <li key={entry.id} className="flex items-baseline gap-2 text-sm">
          <span className="font-medium">{entry.actorName ?? 'Someone'}</span>
          <span className="text-muted-foreground">{describeActivity(entry.action, entry.metadata as Record<string, unknown>)}</span>
          <span className="ml-auto shrink-0 text-xs text-subtle-foreground">{timeAgo(entry.createdAt)}</span>
        </li>
      ))}
    </ol>
  );
}
