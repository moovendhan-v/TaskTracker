import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { Building2Icon, ShieldIcon } from 'lucide-react';
import { useState } from 'react';
import { FullPageSpinner } from '@/components/common/full-page-spinner';
import { Logo } from '@/components/common/logo';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { toast } from '@/components/ui/sonner';
import { useCurrentUser } from '@/core/auth/use-current-user';
import { getErrorMessage } from '@/lib/errors';
import { workspacesApi } from '../api/workspaces.api';
import { WorkspaceForm } from '../components/workspace-form';
import { useCreateWorkspace } from '../hooks/use-workspace-mutations';

const SELECT = 'h-9 w-full rounded-md border bg-background px-2 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';

/**
 * Where someone without a workspace lands (A5: workspaces belong to organizations). Owners and
 * admins of an organization start one in it; the platform admin starts with organizations;
 * everyone else waits to be added (the form would only be refused).
 */
export function OnboardingPage() {
  const me = useCurrentUser();
  const context = useQuery({ queryKey: ['workspaces', 'onboarding'], queryFn: workspacesApi.onboarding });
  if (me.isLoading || context.isLoading) return <FullPageSpinner />;
  const runs = context.data?.runs ?? [];
  const canStart = runs.length > 0 || Boolean(context.data?.openSignUp);
  const platformAdmin = me.data?.platformRole === 'SUPER_ADMIN';

  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-8 p-6">
      <Logo />
      {canStart ? (
        <StartWorkspace organizations={runs} />
      ) : platformAdmin ? (
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldIcon className="size-5 text-muted-foreground" /> You run this TaskFlow
            </CardTitle>
            <CardDescription>
              Start with an organization (a company): create it and invite its first owner, who then sets up workspaces and invites the team. To run one yourself, invite your own email as
              its owner.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild className="w-full">
              <Link to="/admin/organizations">Open Admin → Organizations</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>You’re not in a workspace yet</CardTitle>
            <CardDescription>Workspaces belong to your organization, and its owners and admins add people to them. Ask them to add you; it shows up here.</CardDescription>
          </CardHeader>
          {context.data?.memberOf.length ? (
            <CardContent className="grid gap-2">
              {context.data.memberOf.map((organization) => (
                <Link key={organization.id} to="/o/$organizationId" params={{ organizationId: organization.id }} className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm hover:bg-accent">
                  <Building2Icon className="size-4 text-muted-foreground" /> {organization.name}
                </Link>
              ))}
            </CardContent>
          ) : null}
        </Card>
      )}
    </div>
  );
}

function StartWorkspace({ organizations }: { organizations: { id: string; name: string }[] }) {
  const navigate = useNavigate();
  const create = useCreateWorkspace();
  const [organizationId, setOrganizationId] = useState(organizations[0]?.id ?? '');
  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle>Set up your workspace</CardTitle>
        <CardDescription>
          {organizations.length === 1 ? `In ${organizations[0]!.name}. ` : ''}You can invite your team and add more workspaces later.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {organizations.length > 1 ? (
          <div className="grid gap-1.5">
            <Label htmlFor="onboarding-organization">Organization</Label>
            <select id="onboarding-organization" value={organizationId} onChange={(event) => setOrganizationId(event.target.value)} className={SELECT}>
              {organizations.map((organization) => (
                <option key={organization.id} value={organization.id}>
                  {organization.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <WorkspaceForm
          submitLabel="Create workspace"
          busy={create.isPending}
          onSubmit={(values) =>
            create.mutate(
              { ...values, ...(organizationId ? { organizationId } : {}) },
              {
                onSuccess: (workspace) => void navigate({ to: '/w/$workspaceId', params: { workspaceId: workspace.id } }),
                onError: (error) => toast.error(getErrorMessage(error)),
              },
            )
          }
        />
      </CardContent>
    </Card>
  );
}
