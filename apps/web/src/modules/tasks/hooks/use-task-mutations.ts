import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { BulkUpdateTasksRequest, CreateTaskRequest, TaskRelationKind, TaskResponse, TaskStatusResponse, UpdateTaskRequest } from '@taskflow/shared-types';
import { notify } from '@/components/kit/notify';
import { queryKeys } from '@/lib/query-keys';
import { tasksApi } from '../api/tasks.api';
import { optimisticallyUpdateTask } from './task-cache';

/** What the bulk bar can change on several tasks at once. */
export type BulkTaskChange = Omit<BulkUpdateTasksRequest, 'taskIds'>;

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

/** Where a new task goes: a list, or a space when no list is chosen. */
export interface CreateVariables {
  listId?: string;
  spaceId?: string;
  body: CreateTaskRequest;
}

interface UpdateVariables {
  taskId: string;
  body: UpdateTaskRequest;
  /** The status `body.statusId` points at, so the optimistic copy can show it before the server answers. */
  status?: TaskStatusResponse;
}

export function useTaskMutations(workspaceId: string) {
  const queryClient = useQueryClient();
  const tasksRoot = queryKeys.tasksRoot(workspaceId);
  const invalidate = () => {
    // Sprint progress and dashboards count tasks by status and sprint.
    void queryClient.invalidateQueries({ queryKey: queryKeys.sprintsRoot(workspaceId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboardRoot(workspaceId) });
    return queryClient.invalidateQueries({ queryKey: tasksRoot });
  };
  const onError = (error: unknown) => notify.error(error);

  /** Into a list, or straight into a space (its first list, added if it has none). */
  const create = useMutation({
    mutationFn: ({ listId, spaceId, body }: CreateVariables) => {
      if (listId) return tasksApi.create(workspaceId, listId, body);
      if (spaceId) return tasksApi.createInSpace(workspaceId, spaceId, body);
      throw new Error('Choose a project');
    },
    onSuccess: (_task, { listId }) => {
      if (!listId) void queryClient.invalidateQueries({ queryKey: queryKeys.lists(workspaceId) });
      return invalidate();
    },
    onError,
  });

  /** Optimistic: the row or card moves at once and rolls back if the server refuses. */
  const update = useMutation({
    mutationFn: ({ taskId, body }: UpdateVariables) => tasksApi.update(workspaceId, taskId, body),
    onMutate: ({ taskId, body, status }) =>
      optimisticallyUpdateTask(queryClient, workspaceId, taskId, (task) => applyPatch(task, body, status)),
    onError: (error, _variables, rollback) => {
      rollback?.();
      onError(error);
    },
    onSettled: invalidate,
  });

  /**
   * The same change to several tasks (bulk bar), in one request. Tasks that can't change (blocked,
   * no access) are reported with the reason; the others still change.
   */
  const updateMany = useMutation({
    mutationFn: ({ taskIds, body }: { taskIds: readonly string[]; body: BulkTaskChange }) => tasksApi.updateMany(workspaceId, { ...body, taskIds: [...taskIds] }),
    onSuccess: ({ updatedIds, failed }) => {
      if (updatedIds.length) notify.success(`Updated ${plural(updatedIds.length, 'task')}`);
      if (failed[0]) {
        const more = failed.length > 1 ? ` (and ${failed.length - 1} more)` : '';
        notify.error({ message: `${plural(failed.length, 'task')} not changed: ${failed[0].message}${more}` });
      }
    },
    onError,
    onSettled: invalidate,
  });

  const remove = useMutation({ mutationFn: (taskId: string) => tasksApi.remove(workspaceId, taskId), onSuccess: invalidate, onError });

  const watch = useMutation({
    mutationFn: ({ taskId, watching }: { taskId: string; watching: boolean }) => tasksApi.watch(workspaceId, taskId, watching),
    onSuccess: (_result, { taskId }) => queryClient.invalidateQueries({ queryKey: queryKeys.taskWatchers(workspaceId, taskId) }),
    onError,
  });

  const relate = useMutation({
    mutationFn: ({ taskId, relatedTaskId, kind }: { taskId: string; relatedTaskId: string; kind: TaskRelationKind }) => tasksApi.relate(workspaceId, taskId, relatedTaskId, kind),
    onSuccess: invalidate,
    onError,
  });

  /** Links to a task by its number, as people type it ("#42" or "42"). */
  const relateByNumber = useMutation({
    mutationFn: async ({ taskId, number, kind }: { taskId: string; number: number; kind: TaskRelationKind }) => {
      const other = await tasksApi.byNumber(workspaceId, number);
      return tasksApi.relate(workspaceId, taskId, other.id, kind);
    },
    onSuccess: invalidate,
    onError,
  });

  const unrelate = useMutation({ mutationFn: (relationId: string) => tasksApi.unrelate(workspaceId, relationId), onSuccess: invalidate, onError });

  return { create, update, updateMany, remove, watch, relate, relateByNumber, unrelate };
}

function applyPatch(task: TaskResponse, body: UpdateTaskRequest, status: TaskStatusResponse | undefined): TaskResponse {
  const { title, description, priority, startDate, dueDate, assigneeId, assigneeIds, position, sprintId, type, estimateMinutes, progress } = body;
  return {
    ...task,
    ...(title !== undefined && { title }),
    ...(description !== undefined && { description }),
    ...(status !== undefined && status.id === body.statusId && { status, statusId: status.id }),
    ...(priority !== undefined && { priority }),
    ...(startDate !== undefined && { startDate }),
    ...(dueDate !== undefined && { dueDate }),
    ...(assigneeId !== undefined && { assigneeId }),
    ...(assigneeIds !== undefined && {
      assigneeIds,
      assigneeId: assigneeIds[0] ?? null,
    }),
    ...(position !== undefined && { position }),
    ...(sprintId !== undefined && { sprintId }),
    ...(type !== undefined && { type }),
    ...(estimateMinutes !== undefined && { estimateMinutes }),
    ...(progress !== undefined && { progress }),
  };
}
