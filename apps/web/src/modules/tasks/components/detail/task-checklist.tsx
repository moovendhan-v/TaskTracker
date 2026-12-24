import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CHECKLIST_TITLE_MAX, checklistProgress, TASK_CHECKLIST_MAX, type ChecklistItemResponse, type TaskResponse } from '@taskflow/shared-types';
import { ArrowDownIcon, ArrowUpIcon, ListChecksIcon, XIcon } from 'lucide-react';
import { useState } from 'react';
import { notify } from '@/components/kit/notify';
import { Section } from '@/components/kit/section';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/cn';
import { isPending, optimisticAdd, optimisticPatch, optimisticRemove, optimisticReorder, pendingId } from '@/lib/optimistic';
import { queryKeys } from '@/lib/query-keys';
import { usePermissions } from '@/modules/workspaces';
import { checklistApi } from '../../api/attachments.api';

/** Under tasksRoot, so the live 'task_checklist' event refreshes it everywhere. */
export const checklistKey = (workspaceId: string, taskId: string) => [...queryKeys.tasksRoot(workspaceId), 'checklist', taskId] as const;

/**
 * The task's checklist (C2): steps to tick off, in order, with how far along it is. People
 * who can edit the task add, rename, tick, reorder and remove steps; everyone who can see
 * the task sees them (and who ticked each one).
 */
export function TaskChecklist({ workspaceId, task }: { workspaceId: string; task: TaskResponse }) {
  const queryClient = useQueryClient();
  const { canIn } = usePermissions(workspaceId);
  const canEdit = canIn(task.spaceId, 'task.update');
  const key = checklistKey(workspaceId, task.id);
  const { data: steps = [] } = useQuery({ queryKey: key, queryFn: () => checklistApi.list(workspaceId, task.id) });
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<{ id: string; title: string } | null>(null);
  const progress = checklistProgress(steps);
  const refresh = () => queryClient.invalidateQueries({ queryKey: key });
  /**
   * Every change shows at once (`apply`), then goes to the server; if it's refused, `apply`'s undo
   * puts the list back and the message says why. Either way the list is refetched afterwards.
   */
  const change = async (apply: () => Promise<() => void>, work: () => Promise<unknown>) => {
    const undo = await apply();
    try {
      await work();
    } catch (error) {
      undo();
      notify.error(error);
    } finally {
      void refresh();
    }
  };

  const add = async () => {
    const title = draft.trim();
    if (!title) return;
    setDraft('');
    const step: ChecklistItemResponse = {
      id: pendingId(),
      taskId: task.id,
      title,
      done: false,
      doneAt: null,
      doneByName: null,
      position: (steps.at(-1)?.position ?? 0) + 1,
      createdAt: new Date().toISOString(),
    };
    await change(() => optimisticAdd(queryClient, key, step), () => checklistApi.add(workspaceId, task.id, title));
  };
  const tick = (step: ChecklistItemResponse, done: boolean) =>
    // Shown at once; the server's answer (who ticked it) follows.
    void change(() => optimisticPatch<ChecklistItemResponse>(queryClient, key, step.id, (item) => ({ ...item, done })), () => checklistApi.update(workspaceId, step.id, { done }));
  const rename = async () => {
    if (!editing) return;
    const { id } = editing;
    const title = editing.title.trim();
    setEditing(null);
    const step = steps.find((item) => item.id === id);
    if (!step || !title || title === step.title) return;
    await change(() => optimisticPatch<ChecklistItemResponse>(queryClient, key, id, (item) => ({ ...item, title })), () => checklistApi.update(workspaceId, id, { title }));
  };
  const move = (index: number, by: -1 | 1) => {
    const step = steps[index]!;
    // Before the step that will follow it: two ahead going down (or the end), one back going up.
    const before = by === -1 ? steps[index - 1]!.id : (steps[index + 2]?.id ?? null);
    const reorder = (items: ChecklistItemResponse[]) => {
      const copy = items.slice();
      const [moved] = copy.splice(index, 1);
      copy.splice(index + by, 0, moved!);
      return copy;
    };
    void change(() => optimisticReorder(queryClient, key, reorder), () => checklistApi.move(workspaceId, step.id, before));
  };
  const remove = (step: ChecklistItemResponse) =>
    void change(() => optimisticRemove<ChecklistItemResponse>(queryClient, key, step.id), () => checklistApi.remove(workspaceId, step.id));

  if (!canEdit && steps.length === 0) return null;
  return (
    <Section
      storageKey="task-detail:checklist"
      className="border-t pt-4"
      title={
        <span className="flex items-center gap-2 text-sm font-semibold">
          <ListChecksIcon className="size-4 text-muted-foreground" /> Checklist
        </span>
      }
      actions={
        progress.total ? (
          <span className="font-mono text-xs text-muted-foreground" aria-label={`${progress.done} of ${progress.total} steps done`}>
            {progress.done}/{progress.total}
          </span>
        ) : undefined
      }
    >
      <div className="grid gap-2 pt-1">
        {progress.total ? (
          <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Checklist progress" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}>
            <div className="h-full rounded-full bg-good transition-[width]" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
          </div>
        ) : null}
        <ul aria-label="Steps" className="grid gap-0.5">
          {steps.map((step, index) => (
            <li key={step.id} aria-busy={isPending(step) || undefined} className={cn('group/step flex min-h-8 items-center gap-2 rounded-md px-1 hover:bg-muted/50', isPending(step) && 'opacity-60')}>
              <Checkbox
                checked={step.done}
                disabled={!canEdit || isPending(step)}
                onCheckedChange={(checked) => tick(step, checked === true)}
                aria-label={`${step.done ? 'Untick' : 'Tick'} “${step.title}”`}
              />
              {editing?.id === step.id ? (
                <Input
                  autoFocus
                  value={editing.title}
                  maxLength={CHECKLIST_TITLE_MAX}
                  aria-label="Step"
                  className="h-7"
                  onChange={(event) => setEditing({ id: step.id, title: event.target.value })}
                  onBlur={() => void rename()}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') void rename();
                    if (event.key === 'Escape') setEditing(null);
                  }}
                />
              ) : (
                <button
                  type="button"
                  disabled={!canEdit || isPending(step)}
                  onClick={() => setEditing({ id: step.id, title: step.title })}
                  title={step.done && step.doneByName ? `Done by ${step.doneByName}` : undefined}
                  className={cn('min-w-0 flex-1 truncate text-left text-sm disabled:cursor-default', step.done && 'text-muted-foreground line-through')}
                >
                  {step.title}
                </button>
              )}
              {isPending(step) ? <span className="shrink-0 text-xs text-muted-foreground">Saving…</span> : null}
              {canEdit && editing?.id !== step.id && !isPending(step) ? (
                <span className="flex shrink-0 opacity-0 transition-opacity group-focus-within/step:opacity-100 group-hover/step:opacity-100">
                  <Button variant="ghost" size="icon-sm" aria-label={`Move “${step.title}” up`} disabled={index === 0} onClick={() => move(index, -1)}>
                    <ArrowUpIcon />
                  </Button>
                  <Button variant="ghost" size="icon-sm" aria-label={`Move “${step.title}” down`} disabled={index === steps.length - 1} onClick={() => move(index, 1)}>
                    <ArrowDownIcon />
                  </Button>
                  <Button variant="ghost" size="icon-sm" aria-label={`Remove “${step.title}”`} onClick={() => remove(step)}>
                    <XIcon />
                  </Button>
                </span>
              ) : null}
            </li>
          ))}
        </ul>
        {canEdit && steps.length < TASK_CHECKLIST_MAX ? (
          <Input
            value={draft}
            maxLength={CHECKLIST_TITLE_MAX}
            placeholder="Add a step, then press Enter"
            aria-label="New step"
            className="h-8"
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void add();
              }
            }}
          />
        ) : null}
      </div>
    </Section>
  );
}
