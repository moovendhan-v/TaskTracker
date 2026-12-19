import { useQueries } from '@tanstack/react-query';
import { useState } from 'react';
import type { BugResponse } from '@taskflow/shared-types';
import { BugIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ErrorState } from '@/components/common/error-state';
import { useSpaces } from '@/modules/spaces';
import { usePermissions } from '@/modules/workspaces';
import { useOpenTask } from '@/modules/tasks';
import { bugKeys, useBugMutations } from '../hooks/use-bugs';
import { bugsApi } from '../api/bugs.api';
import { BugDetail } from '../components/bug-detail';
import { ReportBugDialog } from '../components/report-bug-dialog';

export function BugTriagePage({ workspaceId }: { workspaceId: string }) {
  return <Triage key={workspaceId} workspaceId={workspaceId} />;
}
function Triage({ workspaceId }: { workspaceId: string }) {
  const { markDuplicate } = useBugMutations(workspaceId);
  const spaces = useSpaces(workspaceId);
  const { canIn } = usePermissions(workspaceId);
  const [space, setSpace] = useState('');
  const [release, setRelease] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const openTask = useOpenTask();
  const available = (spaces.data ?? []).filter((s) => canIn(s.id, 'task.view'));
  const visible = available.filter((s) => !space || s.id === space);
  const filter = { kinds: ['bug' as const], environments: ['production' as const] };
  const queries = useQueries({
    queries: visible.map((s) => ({
      queryKey: bugKeys.list(workspaceId, s.id, filter),
      queryFn: () => bugsApi.list(workspaceId, s.id, filter),
    })),
  });
  const reports = queries.flatMap((q) => q.data ?? []);
  const groups = new Map<string, BugResponse[]>();
  const byId = new Map(reports.map((b) => [b.taskId, b]));
  for (const b of reports) {
    if (release && b.release !== release) continue;
    const canonical = byId.get(b.duplicateOfTaskId ?? b.taskId);
    const key = canonical
      ? JSON.stringify([canonical.spaceId, canonical.module, canonical.title.trim().toLowerCase()])
      : b.duplicateOfTaskId!;
    const group = groups.get(key) ?? [];
    group.push(b);
    groups.set(key, group);
  }
  const field = 'rounded-md border bg-card p-2 text-sm';
  return (
    <main className="min-h-0 flex-1 overflow-auto">
      <div className="mx-auto grid max-w-6xl gap-5 p-6">
        <header className="flex items-center gap-3">
          <BugIcon className="size-6 text-primary" />
          <h1 className="text-2xl font-semibold">Bug triage</h1>
        </header>
        <p className="text-sm text-muted-foreground">
          Production reports grouped by matching title and module or confirmed duplicate links. Compare releases and inspect the evidence
          before linking reports.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <label>
            Space{' '}
            <select
              className={field}
              value={space}
              onChange={(e) => {
                setSpace(e.target.value);
                setRelease('');
              }}
            >
              <option value="">All spaces</option>
              {available.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Release{' '}
            <select className={field} value={release} onChange={(e) => setRelease(e.target.value)}>
              <option value="">All releases</option>
              {[...new Set(reports.flatMap((b) => (b.release ? [b.release] : [])))].sort().map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
          {space && canIn(space, 'task.create') && <Button onClick={() => setReporting(true)}>Report a bug</Button>}
        </div>
        {spaces.isError && <ErrorState error={spaces.error} onRetry={() => void spaces.refetch()} />}
        {queries.map(
          (q, i) =>
            q.isError && (
              <div key={visible[i]!.id}>
                {visible[i]!.name}
                <ErrorState error={q.error} onRetry={() => void q.refetch()} />
              </div>
            ),
        )}
        {(spaces.isLoading || queries.some((q) => q.isLoading)) && <p role="status">Loading reports…</p>}
        {spaces.isSuccess && queries.every((q) => q.isSuccess) && !groups.size && <p>No matching production reports.</p>}
        {[...groups.values()]
          .sort((a, b) => b.length - a.length || a[0]!.severity.localeCompare(b[0]!.severity))
          .map((group) => {
            const primary =
              [...group].filter((b) => !b.duplicateOfTaskId).sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0] ?? group[0]!;
            const counts = new Map<string, number>();
            for (const b of group) {
              const r = b.release ?? 'Release unknown';
              counts.set(r, (counts.get(r) ?? 0) + 1);
            }
            return (
              <section key={primary.taskId} className="rounded-xl border bg-card p-4">
                <div className="flex items-start justify-between gap-3">
                  <button
                    className="text-left font-semibold hover:underline"
                    onClick={() => setSelected(primary.duplicateOfTaskId ?? primary.taskId)}
                  >
                    {primary.title}
                  </button>
                  <span className="text-sm">
                    {group.length} {group.length === 1 ? 'report' : 'reports'}
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{[...counts].map(([r, n]) => r + ' · ' + n).join('   /   ')}</p>
                <ul className="mt-3 divide-y">
                  {group.map((b) => (
                    <li key={b.taskId}>
                      <button className="flex w-full flex-wrap gap-3 py-2 text-left text-sm" onClick={() => setSelected(b.taskId)}>
                        <strong>#{b.number}</strong>
                        <span>
                          {b.severity} · {b.qaState}
                        </span>
                        <span>{b.release ?? 'Release unknown'}</span>
                        <span className="text-muted-foreground">
                          {b.consoleErrors} console errors · {b.failedRequests} failed requests
                        </span>
                      </button>
                      {b.taskId !== primary.taskId &&
                        !b.duplicateOfTaskId &&
                        !primary.duplicateOfTaskId &&
                        canIn(b.spaceId, 'task.update') && (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={markDuplicate.isPending}
                            onClick={() => markDuplicate.mutate({ taskId: b.taskId, ofTaskId: primary.taskId })}
                          >
                            Mark #{b.number} as duplicate of #{primary.number}
                          </Button>
                        )}
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        {selected && (
          <BugDetail
            workspaceId={workspaceId}
            taskId={selected}
            onClose={() => setSelected(null)}
            onOpenBug={setSelected}
            onOpenTask={openTask}
          />
        )}
        {reporting && (
          <ReportBugDialog
            initialEnvironment="production"
            workspaceId={workspaceId}
            spaceId={space}
            open
            onOpenChange={setReporting}
            onCreated={setSelected}
          />
        )}
      </div>
    </main>
  );
}
