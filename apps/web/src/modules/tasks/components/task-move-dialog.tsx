import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { TaskResponse } from '@taskflow/shared-types';
import { Modal } from '@/components/kit/modal';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/sonner';
import { queryKeys } from '@/lib/query-keys';
import { getErrorMessage } from '@/lib/errors';
import { useLists } from '@/modules/lists';
import { useSpaces } from '@/modules/spaces';
import { useSprints } from '@/modules/sprints';
import { usePermissions } from '@/modules/workspaces';
import { useTask } from '../hooks/use-tasks';
import { tasksApi } from '../api/tasks.api';

interface Props {
  workspaceId: string;
  taskId: string;
  destination?: string;
  onClose: () => void;
}
export function TaskMoveDialog(props: Props) {
  const query = useTask(props.workspaceId, props.taskId);
  return (
    <Modal
      open
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
      size="sm"
      title="Move task"
      description={query.data?.title ?? 'Choose a destination for this task.'}
    >
      {query.isError ? (
        <p className="p-4" role="alert">
          {getErrorMessage(query.error)}
        </p>
      ) : query.data ? (
        <MoveForm {...props} task={query.data} />
      ) : (
        <p className="p-4">Loading task…</p>
      )}
    </Modal>
  );
}
function MoveForm({ workspaceId, task, destination, onClose }: Props & { task: TaskResponse }) {
  const [space, setSpace] = useState(task.parentId ? task.spaceId : (destination ?? task.spaceId));
  const [list, setList] = useState(space === task.spaceId ? task.listId : '');
  const [sprint, setSprint] = useState(space === task.spaceId ? (task.sprintId ?? '') : '');
  const spaces = useSpaces(workspaceId);
  const lists = useLists(workspaceId);
  const sprints = useSprints(workspaceId, space);
  const { canIn } = usePermissions(workspaceId);
  const cache = useQueryClient();
  const choices = lists.data?.filter((l) => l.spaceId === space) ?? [];
  const target = list || choices[0]?.id || null;
  const cross = space !== task.spaceId;
  const plan = canIn(space, 'sprint.manage') && canIn(task.spaceId, 'sprint.manage');
  const mutation = useMutation({
    mutationFn: () => tasksApi.relocate(workspaceId, task.id, task.listId, space, target, sprint || null),
    onSuccess: async () => {
      await Promise.all(
        [
          queryKeys.tasksRoot(workspaceId),
          queryKeys.sprintsRoot(workspaceId),
          queryKeys.spaceCounts(workspaceId),
          queryKeys.dashboardRoot(workspaceId),
          queryKeys.lists(workspaceId),
        ].map((queryKey) => cache.invalidateQueries({ queryKey })),
      );
      toast.success('Task moved');
      onClose();
    },
  });
  const field = 'w-full rounded-md border bg-background p-2 text-sm';
  return (
    <form
      className="grid gap-4 p-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (!mutation.isPending) mutation.mutate();
      }}
    >
      <label className="grid gap-1 text-sm font-medium">
        Destination space
        <select
          aria-label="Destination space"
          className={field}
          value={space}
          disabled={!!task.parentId}
          onChange={(e) => {
            const id = e.target.value;
            setSpace(id);
            setList(id === task.spaceId ? task.listId : '');
            setSprint(id === task.spaceId ? (task.sprintId ?? '') : '');
          }}
        >
          {spaces.data
            ?.filter((s) => canIn(s.id, 'task.update') && (s.id === task.spaceId || canIn(s.id, 'task.create')))
            .map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
        </select>
      </label>
      <label className="grid gap-1 text-sm font-medium">
        List
        <select
          aria-label="Destination list"
          className={field}
          disabled={!!task.parentId}
          value={target ?? ''}
          onChange={(e) => setList(e.target.value)}
        >
          {!choices.length && <option value="">Default list</option>}
          {choices.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1 text-sm font-medium">
        Sprint
        <select
          aria-label="Destination sprint"
          className={field}
          value={sprint}
          disabled={!plan}
          onChange={(e) => setSprint(e.target.value)}
        >
          <option value="">Backlog</option>
          {sprints.data
            ?.filter((s) => s.status !== 'completed' || s.id === task.sprintId)
            .map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {s.status}
              </option>
            ))}
        </select>
      </label>
      {cross && (
        <p className="text-sm text-muted-foreground">
          Subtasks move with their parent and return to the destination backlog. Statuses are matched by category.
        </p>
      )}
      {task.parentId && <p className="text-sm text-muted-foreground">Move the parent task to change this subtask’s space or list.</p>}
      {(mutation.error || lists.error || spaces.error || sprints.error) && (
        <p role="alert" className="text-sm text-destructive">
          {getErrorMessage(mutation.error ?? lists.error ?? spaces.error ?? sprints.error)}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={
            mutation.isPending ||
            !lists.isSuccess ||
            !spaces.isSuccess ||
            !sprints.isSuccess ||
            (!cross && target === task.listId && sprint === (task.sprintId ?? ''))
          }
        >
          Move task
        </Button>
      </div>
    </form>
  );
}
