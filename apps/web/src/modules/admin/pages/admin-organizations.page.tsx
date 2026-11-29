import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2Icon, PlusIcon, RotateCwIcon, XIcon } from 'lucide-react';
import { Link } from '@tanstack/react-router';
import { useDeferredValue, useState } from 'react';
import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { PageHeader } from '@/components/common/page-header';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/sonner';
import { formatLongDate } from '@/lib/dates';
import { getErrorMessage } from '@/lib/errors';
import { adminApi } from '../api/admin.api';
import { SearchBox } from '../components/search-box';

const KEY = ['admin', 'organizations'] as const;
const onError = (error: unknown) => toast.error(getErrorMessage(error));

/**
 * A5: the platform admin's organizations (companies). Creating one invites its first owner, who
 * then invites their people. The API checks the platform role on every call.
 */
export function AdminOrganizationsPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const deferred = useDeferredValue(search.trim());
  const organizations = useQuery({ queryKey: [...KEY, deferred], queryFn: () => adminApi.organizations(deferred || null) });
  const invitations = useQuery({ queryKey: [...KEY, 'invitations'], queryFn: adminApi.invitations });
  const refresh = () => queryClient.invalidateQueries({ queryKey: KEY });
  const revoke = useMutation({ mutationFn: adminApi.revokeInvitation, onSuccess: refresh });
  const resend = useMutation({ mutationFn: adminApi.resendInvitation, onSuccess: refresh });
  const names = new Map((organizations.data ?? []).map((organization) => [organization.id, organization.name]));
  const pending = (invitations.data ?? []).filter((invitation) => invitation.state === 'open' || invitation.state === 'expired');

  return (
    <div className="flex-1 overflow-y-auto">
      <PageHeader
        title="Organizations"
        description="Every company on TaskFlow. Accounts are invite-only: each organization's owners invite their people."
        icon={<Building2Icon className="size-5 text-muted-foreground" />}
        actions={
          <>
            <SearchBox label="Search organizations" value={search} onChange={setSearch} />
            <CreateOrganizationDialog onCreated={refresh} />
          </>
        }
      />
      <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] gap-6 p-4 md:p-6">
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-2 font-medium">Organization</th>
                <th scope="col" className="px-4 py-2 font-medium">Owners</th>
                <th scope="col" className="px-4 py-2 font-medium">People</th>
                <th scope="col" className="px-4 py-2 font-medium">Workspaces</th>
                <th scope="col" className="px-4 py-2 font-medium">Invited</th>
                <th scope="col" className="px-4 py-2 font-medium">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {organizations.data?.map((organization) => (
                <tr key={organization.id}>
                  <td className="px-4 py-2 font-medium">
                    <Link to="/o/$organizationId" params={{ organizationId: organization.id }} className="hover:underline">
                      {organization.name}
                    </Link>
                  </td>
                  <td className="px-4 py-2">{organization.ownerNames.join(', ') || <span className="text-muted-foreground">Owner invited</span>}</td>
                  <td className="px-4 py-2 tabular-nums">{organization.memberCount}</td>
                  <td className="px-4 py-2 tabular-nums">{organization.workspaceCount}</td>
                  <td className="px-4 py-2 tabular-nums">{organization.openInvitationCount}</td>
                  <td className="px-4 py-2 text-muted-foreground">{formatLongDate(organization.createdAt)}</td>
                </tr>
              ))}
              {organizations.data?.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-muted-foreground">
                    No organizations yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        <section aria-labelledby="admin-invitations">
          <h2 id="admin-invitations" className="mb-2 text-sm font-semibold">
            Pending invitations
          </h2>
          {pending.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nobody is waiting on an invitation.</p>
          ) : (
            <ul className="divide-y rounded-xl border bg-card">
              {pending.map((invitation) => (
                <li key={invitation.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{invitation.email}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {names.get(invitation.organizationId) ?? 'Organization'} · {invitation.organizationRole}
                      {invitation.workspaceName ? ` · ${invitation.workspaceName}` : ''}
                      {invitation.state === 'expired' ? ' · link expired' : ` · until ${formatLongDate(invitation.expiresAt)}`}
                    </p>
                  </div>
                  <Button variant="ghost" size="sm" disabled={resend.isPending} onClick={() => resend.mutate(invitation.id, { onSuccess: () => toast.success(`Sent a new link to ${invitation.email}`), onError })}>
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
                    onConfirm={() => revoke.mutateAsync(invitation.id).catch(onError)}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function CreateOrganizationDialog({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const create = useMutation({
    mutationFn: () => adminApi.createOrganization(name.trim(), ownerEmail.trim()),
    onSuccess: (invitation) => {
      toast.success(`Created ${name.trim()} and invited ${invitation.email} as its owner`);
      setName('');
      setOwnerEmail('');
      setOpen(false);
      onCreated();
    },
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">
          <PlusIcon /> New organization
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New organization</DialogTitle>
          <DialogDescription>A company on TaskFlow. Its first owner gets an email to join (or create their account), then invites everyone else.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate();
          }}
        >
          {create.error ? <p className="text-sm text-destructive">{getErrorMessage(create.error)}</p> : null}
          <FormField id="organization-name" label="Name">
            <Input id="organization-name" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
          </FormField>
          <FormField id="organization-owner" label="Owner's email">
            <Input id="organization-owner" type="email" maxLength={254} value={ownerEmail} onChange={(event) => setOwnerEmail(event.target.value)} />
          </FormField>
          <DialogFooter>
            <Button type="submit" disabled={create.isPending || !name.trim() || !ownerEmail.trim()}>
              {create.isPending ? 'Creating…' : 'Create and invite'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
