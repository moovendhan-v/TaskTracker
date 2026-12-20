import { useQueries } from '@tanstack/react-query';
import { useState } from 'react';
import { CalendarDaysIcon, ChevronRightIcon, PencilIcon, PlusIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ErrorState } from '@/components/common/error-state';
import { useCurrentUser } from '@/core/auth/use-current-user';
import { queryKeys } from '@/lib/query-keys';
import { documentsApi, useDocumentMutations, useDocumentTree } from '@/modules/documents';
import { useMemberName } from '@/modules/members';
import { isClosed, tasksApi, useOpenTask } from '@/modules/tasks';
import { usePermissions } from '@/modules/workspaces';
import { displayDate, dueDate, EVENT_PREFIX, localToday, nextDue, readPlan, type EventPlan } from './calendar-model';
import { EventEditor } from './event-editor';

export function BusinessCalendarPage({ workspaceId }: { workspaceId: string }) {
  const { can } = usePermissions(workspaceId);
  if (!can('doc.view')) return <p className="p-6">Document access is required to view the business calendar.</p>;
  return <Calendar key={workspaceId} workspaceId={workspaceId} />;
}
function Calendar({ workspaceId }: { workspaceId: string }) {
  const tree = useDocumentTree(workspaceId, EVENT_PREFIX.trim());
  const docs = (tree.isPlaceholderData ? [] : (tree.data ?? [])).filter((d) => d.kind === 'page' && d.title.startsWith(EVENT_PREFIX));
  const records = useQueries({
    queries: docs.map((d) => ({
      queryKey: queryKeys.document(workspaceId, d.id),
      queryFn: () => documentsApi.get({ workspaceId, documentId: d.id }),
    })),
  });
  const events = docs.flatMap((doc, index) => {
    const plan = readPlan(records[index]?.data?.content ?? '');
    return plan ? [{ doc, plan, title: doc.title.slice(EVENT_PREFIX.length) }] : [];
  });
  const [past, setPast] = useState(false);
  const [attentionOnly, setAttentionOnly] = useState(false);
  const today = localToday();
  const visible = events.filter(({ plan }) => (past ? plan.date < today : plan.date >= today));
  const ids = [...new Set(visible.flatMap(({ plan }) => plan.prerequisites.map((item) => item.taskId)))];
  const tasks = useQueries({
    queries: ids.map((id) => ({
      queryKey: queryKeys.task(workspaceId, id),
      queryFn: () => tasksApi.get(workspaceId, id),
      retry: false as const,
    })),
  });
  const closed = new Set(
    ids.filter((_, i) => {
      const t = tasks[i]?.data;
      return t && isClosed(t);
    }),
  );
  const names = new Map<string, string>();
  tasks.forEach((q) => {
    if (q.data) names.set(q.data.id, q.data.title);
  });
  const sorted = visible
    .map((event) => ({
      ...event,
      next: nextDue(event.plan, closed),
      overdue: event.plan.prerequisites.filter(
        (i) => names.has(i.taskId) && !closed.has(i.taskId) && dueDate(event.plan.date, i.days) < today,
      ).length,
    }))
    .filter((event) => !attentionOnly || !event.plan.owner || event.overdue > 0)
    .sort((a, b) => a.next.localeCompare(b.next) || a.plan.date.localeCompare(b.plan.date) || a.title.localeCompare(b.title));
  const [editor, setEditor] = useState<string | null>(null);
  const editing = events.find((e) => e.doc.id === editor);
  const mutations = useDocumentMutations(workspaceId);
  const me = useCurrentUser();
  const { can } = usePermissions(workspaceId);
  const ownerName = useMemberName(workspaceId);
  const openTask = useOpenTask();
  function save(title: string, plan: EventPlan) {
    const body = { title: EVENT_PREFIX + title, content: JSON.stringify({ version: 1, ...plan }) };
    const options = { onSuccess: () => setEditor(null) };
    if (editing) mutations.update.mutate({ documentId: editing.doc.id, body }, options);
    else if (editor === 'new') mutations.create.mutate(body, options);
  }
  const incomplete = records.some((q) => q.isError || (q.data && !readPlan(q.data.content)));
  return (
    <main className="flex-1 overflow-auto p-5 sm:p-8">
      <div className="mx-auto max-w-5xl">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b pb-6">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">Business calendar</h1>
            <p className="mt-1 text-sm text-muted-foreground">Track launches, renewals and the work due before each event.</p>
          </div>
          {can('doc.create') && (
            <Button onClick={() => setEditor('new')}>
              <PlusIcon />
              New event
            </Button>
          )}
        </header>
        <div className="my-5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-1 rounded-lg bg-muted p-1">
            {['Upcoming', 'Past'].map((label, i) => (
              <Button
                key={label}
                size="sm"
                aria-pressed={past === Boolean(i)}
                variant={past === Boolean(i) ? 'outline' : 'ghost'}
                onClick={() => setPast(Boolean(i))}
              >
                {label}
              </Button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={attentionOnly} onChange={(e) => setAttentionOnly(e.target.checked)} />
            Needs attention
          </label>
          <span className="text-xs text-muted-foreground">Sorted by next due date</span>
        </div>
        {incomplete && (
          <p role="alert" className="mb-3 text-sm">
            Some calendar records could not be read.
          </p>
        )}
        {tree.isError ? (
          <ErrorState error={tree.error} onRetry={() => void tree.refetch()} />
        ) : tree.isPending || records.some((q) => q.isPending) ? (
          <p>Loading events…</p>
        ) : !sorted.length ? (
          <div className="rounded-xl border border-dashed p-10 text-center">
            <CalendarDaysIcon className="mx-auto mb-3 text-muted-foreground" />
            <h2>
              No {past ? 'past' : 'upcoming'} events{attentionOnly ? ' needing attention' : ''}
            </h2>
          </div>
        ) : (
          <div className="grid gap-4">
            {sorted.map(({ doc, plan, title, next, overdue }) => {
              return (
                <article key={doc.id} className="overflow-hidden rounded-xl border bg-card">
                  <div className="flex flex-wrap items-start gap-4 p-5">
                    <div className="grid min-w-14 place-content-center rounded-lg border bg-muted px-3 py-2 text-center">
                      <span className="text-[10px] font-semibold uppercase tracking-wider">
                        {new Intl.DateTimeFormat(undefined, { month: 'short', timeZone: 'UTC' }).format(new Date(plan.date))}
                      </span>
                      <strong className="text-xl">{Number(plan.date.slice(-2))}</strong>
                    </div>
                    <div className="min-w-40 flex-1">
                      <h2 className="text-lg font-semibold">{title}</h2>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {displayDate(plan.date)} · {ownerName(plan.owner) || 'No owner'}
                      </p>
                    </div>
                    <div className="text-right text-sm">
                      {overdue > 0 && <p className="font-medium text-destructive">{overdue} overdue</p>}
                      <p className="text-muted-foreground">Next due {displayDate(next)}</p>
                    </div>
                    {(can('doc.manage') || (can('doc.create') && doc.createdById === me.data?.id)) && (
                      <Button size="icon-sm" variant="ghost" aria-label={'Edit ' + title} onClick={() => setEditor(doc.id)}>
                        <PencilIcon />
                      </Button>
                    )}
                  </div>
                  {plan.prerequisites.length > 0 && (
                    <ul className="border-t bg-muted/20 px-5">
                      {[...plan.prerequisites]
                        .sort((a, b) => b.days - a.days)
                        .map((item) => {
                          const date = dueDate(plan.date, item.days);
                          const done = closed.has(item.taskId);
                          return (
                            <li
                              className="flex flex-wrap items-center justify-between gap-2 border-b py-3 text-sm last:border-0"
                              key={item.taskId}
                            >
                              <button
                                className="flex items-center gap-2 text-left font-medium hover:underline disabled:text-muted-foreground"
                                disabled={!names.has(item.taskId)}
                                onClick={() => openTask(item.taskId)}
                              >
                                <ChevronRightIcon size={14} />
                                {names.get(item.taskId) ??
                                  (tasks[ids.indexOf(item.taskId)]?.isPending ? 'Loading task…' : 'Unavailable task')}
                              </button>
                              <span
                                className={
                                  !names.has(item.taskId) || done
                                    ? 'text-muted-foreground'
                                    : date < today
                                      ? 'text-destructive'
                                      : 'text-muted-foreground'
                                }
                              >
                                {!names.has(item.taskId)
                                  ? 'Status unknown'
                                  : done
                                    ? 'Completed'
                                    : date === today
                                      ? 'Due today'
                                      : 'Due ' + displayDate(date)}
                              </span>
                            </li>
                          );
                        })}
                    </ul>
                  )}
                </article>
              );
            })}
          </div>
        )}
        {(editing || editor === 'new') && (
          <EventEditor
            workspaceId={workspaceId}
            title={editing?.title ?? ''}
            {...(editing ? { plan: editing.plan } : {})}
            names={names}
            busy={mutations.create.isPending || mutations.update.isPending}
            close={() => setEditor(null)}
            save={save}
          />
        )}
      </div>
    </main>
  );
}
