import { useQueries } from '@tanstack/react-query';
import { useState } from 'react';
import { GitPullRequestIcon, LayersIcon } from 'lucide-react';
import { ErrorState } from '@/components/common/error-state';
import { timeAgo } from '@/lib/relative-time';
import { usePermissions } from '@/modules/workspaces';
import { useGithubConnections } from '../hooks/use-integrations';
import { integrationsApi } from '../api/integrations.api';

export function PullQueuePage({ workspaceId }: { workspaceId: string }) {
  return <EngineeringPage key={workspaceId} workspaceId={workspaceId} deployments={false} />;
}
export function EnvironmentMapPage({ workspaceId }: { workspaceId: string }) {
  return <EngineeringPage key={workspaceId} workspaceId={workspaceId} deployments />;
}
type Row = Awaited<ReturnType<typeof integrationsApi.engineeringRows>>[number] & { repo: string };

function TaskLinks({ row, workspaceId }: { row: Row; workspaceId: string }) {
  return (
    <div className="flex flex-wrap gap-2">
      {row.tasks.map((t) => (
        <a key={t.id} className="text-xs text-primary hover:underline" href={'/w/' + workspaceId + '/t/' + t.id}>
          Task #{t.number}
          {t.blockedCount > 0 && ' · blocks ' + t.blockedCount + ' open ' + (t.blockedCount === 1 ? 'task' : 'tasks')}
        </a>
      ))}
    </div>
  );
}

function EnvironmentGroup({ rows, workspaceId }: { rows: Row[]; workspaceId: string }) {
  const latest = rows[0]!;
  const active = rows.find((row) => row.state === 'ACTIVE');
  return (
    <section className="grid gap-3 rounded-xl border bg-card p-5">
      <div>
        <p className="text-xs text-muted-foreground">{latest.repo}</p>
        <h2 className="text-lg font-semibold">{latest.title}</h2>
      </div>
      {active ? (
        <div className="grid gap-1">
          <span className="text-xs font-semibold text-primary">Active deployment</span>
          {active.detail ? <a className="font-mono text-sm underline" href={'https://github.com/' + active.repo + '/commit/' + active.detail}>
            {active.detail.slice(0, 12)}
          </a> : <span>Commit unavailable</span>}
          <TaskLinks row={active} workspaceId={workspaceId} />
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No active deployment in the fetched history.</p>
      )}
      <details>
        <summary className="cursor-pointer text-sm">Deployment history ({rows.length})</summary>
        <ul className="mt-2 grid gap-2">
          {rows.map((r) => (
            <li key={r.number} className="border-t pt-2 text-sm">
              <a className="underline" href={'https://github.com/' + r.repo + '/deployments/activity_log?deployment_id=' + r.number}>
                Deployment #{r.number}
              </a>{' '}
              · {r.state.toLowerCase()} · {timeAgo(r.updatedAt)}
              <TaskLinks row={r} workspaceId={workspaceId} />
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

function EngineeringPage({ workspaceId, deployments }: { workspaceId: string; deployments: boolean }) {
  const { canAll } = usePermissions(workspaceId);
  const allowed = canAll('integration.manage', 'task.view');
  const connections = useGithubConnections(workspaceId, allowed);
  const repos = (connections.data ?? []).filter((c) => c.viaApp);
  const [filter, setFilter] = useState('');
  const visible = repos.filter((r) => !filter || r.id === filter);
  const queries = useQueries({
    queries: visible.map((r) => ({
      queryKey: ['github-engineering', workspaceId, r.id, deployments],
      queryFn: () => integrationsApi.engineeringRows(workspaceId, r.id, deployments),
      staleTime: 60000,
      retry: false,
      enabled: allowed,
    })),
  });
  const rows = queries
    .flatMap((q, i) => (q.data ?? []).map((row) => ({ ...row, repo: visible[i]!.repo })))
    .sort((a, b) => (deployments ? b.updatedAt.localeCompare(a.updatedAt) : a.updatedAt.localeCompare(b.updatedAt)));
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const key = deployments ? row.repo + '/' + row.title : row.state;
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  const Icon = deployments ? LayersIcon : GitPullRequestIcon;
  return (
    <main className="min-h-0 flex-1 overflow-auto">
      <div className="mx-auto grid max-w-6xl gap-5 p-6">
        <header className="flex items-center gap-3">
          <Icon className="size-6 text-primary" />
          <h1 className="text-2xl font-semibold">{deployments ? 'Environment map' : 'Pull request queue'}</h1>
        </header>
        <p className="text-sm text-muted-foreground">
          {deployments
            ? 'Active commits and the latest 50 deployment records per connected repository.'
            : 'The 50 most recently updated open pull requests per repository, grouped by next action. Oldest updates appear first in each group.'}
        </p>
        {!allowed ? (
          <p>Repository activity requires integration management and task viewing access.</p>
        ) : (
          <>
            <label className="flex items-center gap-2 text-sm">
              Repository{' '}
              <select className="rounded-md border bg-card p-2" value={filter} onChange={(e) => setFilter(e.target.value)}>
                <option value="">All repositories</option>
                {repos.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.repo}
                  </option>
                ))}
              </select>
            </label>
            {connections.isError && <ErrorState error={connections.error} onRetry={() => void connections.refetch()} />}
            {(connections.isLoading || queries.some((q) => q.isLoading)) && <p role="status">Loading repository activity…</p>}
            {queries.map(
              (q, i) =>
                q.isError && (
                  <div key={visible[i]!.id}>
                    <strong>{visible[i]!.repo}</strong>
                    <ErrorState error={q.error} onRetry={() => void q.refetch()} />
                  </div>
                ),
            )}
            {connections.isSuccess && !repos.length && (
              <p>Connect a repository through the GitHub App in workspace settings to see its activity.</p>
            )}
            {queries.length > 0 && queries.every((q) => q.isSuccess) && !rows.length && (
              <p>{deployments ? 'No deployments recorded.' : 'No open pull requests.'}</p>
            )}
            <div className={deployments ? 'grid gap-4 md:grid-cols-2' : 'grid gap-4'}>
              {[...groups].map(([key, items]) =>
                deployments ? (
                  <EnvironmentGroup key={key} rows={items} workspaceId={workspaceId} />
                ) : (
                  <section key={key} className="rounded-xl border bg-card">
                    <h2 className="border-b px-4 py-3 font-semibold">
                      {key} <span className="text-muted-foreground">{items.length}</span>
                    </h2>
                    <ul className="divide-y">
                      {items.map((r) => (
                        <li key={r.repo + '#' + r.number} className="grid gap-1 px-4 py-3">
                          <a className="font-medium hover:underline" href={'https://github.com/' + r.repo + '/pull/' + r.number}>
                            {r.title}
                          </a>
                          <p className="text-xs text-muted-foreground">
                            {r.repo} #{r.number} · {r.detail} · updated {timeAgo(r.updatedAt)}
                          </p>
                          <TaskLinks row={r} workspaceId={workspaceId} />
                        </li>
                      ))}
                    </ul>
                  </section>
                ),
              )}
            </div>
          </>
        )}
      </div>
    </main>
  );
}
