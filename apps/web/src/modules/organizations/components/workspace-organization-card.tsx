import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { canManageOrg } from '@taskflow/shared-types';
import { Building2Icon } from 'lucide-react';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { notify } from '@/components/kit/notify';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { organizationKeys, organizationsApi } from '../api/organizations.api';

/**
 * Workspace settings → Organization: which organization the workspace is in (A5: always one),
 * and moving it to another one you run (owner or admin of both). People who manage the
 * workspace see this card; the server checks both sides.
 */
export function WorkspaceOrganizationCard({ workspaceId }: { workspaceId: string }) {
  const queryClient = useQueryClient();
  const current = useQuery({ queryKey: organizationKeys.ofWorkspace(workspaceId), queryFn: () => organizationsApi.ofWorkspace(workspaceId) });
  const mine = useQuery({ queryKey: organizationKeys.all, queryFn: organizationsApi.list });
  const runnable = (mine.data ?? []).filter((org) => canManageOrg(org.role) && org.id !== current.data?.id);
  const [picked, setPicked] = useState('');
  const target = picked || runnable[0]?.id || '';
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: organizationKeys.ofWorkspace(workspaceId) });
    void queryClient.invalidateQueries({ queryKey: organizationKeys.all });
    void queryClient.invalidateQueries({ queryKey: ['workspaces', workspaceId] });
  };
  const attach = useMutation({
    mutationFn: () => organizationsApi.attachWorkspace(workspaceId, target),
    onSuccess: () => {
      refresh();
      notify.success('Moved to the organization');
    },
    onError: (error) => notify.error(error),
  });
  const org = current.data;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Building2Icon className="size-4 text-muted-foreground" /> Organization
        </CardTitle>
        <CardDescription>
          {org ? (
            <>
              In{' '}
              <Link to="/o/$organizationId" params={{ organizationId: org.id }} className="font-medium text-foreground hover:underline">
                {org.name}
              </Link>
              . Its security rules apply here too.
            </>
          ) : (
            'Every workspace belongs to an organization.'
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-end gap-3">
        {runnable.length ? (
          <>
            <div className="grid gap-1.5">
              <Label htmlFor="workspace-organization">Organization</Label>
              <select
                id="workspace-organization"
                value={target}
                onChange={(event) => setPicked(event.target.value)}
                className="h-9 rounded-md border bg-background px-2 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                {runnable.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            </div>
            <ConfirmDialog
              trigger={<Button disabled={!target || attach.isPending}>Move to organization</Button>}
              title="Move this workspace?"
              description="The new organization's security rules apply here instead. Nobody loses access to the workspace."
              confirmLabel="Move"
              onConfirm={() => attach.mutateAsync()}
            />
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            To move it, you need to run another organization too.{' '}
            <Link to="/w/$workspaceId/organizations" params={{ workspaceId }} className="font-medium underline">
              Organizations
            </Link>
          </p>
        )}
      </CardContent>
    </Card>
  );
}
