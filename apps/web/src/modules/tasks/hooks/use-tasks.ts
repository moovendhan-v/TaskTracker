import { type InfiniteData, keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { PAGE_SIZE_MAX, type ResourceQuery, type TaskResponse } from '@taskflow/shared-types';
import { queryKeys } from '@/lib/query-keys';
import { tasksApi, type TaskScope } from '../api/tasks.api';
import { findCachedTask } from './task-cache';

type TaskPage = Awaited<ReturnType<typeof tasksApi.search>> & { hasMore?: boolean };
type PageParam = { page: number; after?: { id: string; position: number; total: number } };

function nextPage(last: TaskPage, useCursor: boolean): PageParam | undefined {
  const end = last.items.at(-1);
  if (!end || !(last.hasMore ?? (last.page * last.pageSize < last.total))) return undefined;
  const page = last.page + 1;
  return useCursor ? { page, after: { id: end.id, position: end.position, total: last.total } } : { page };
}

// A stable selector lets React Query reuse the flattened list on unrelated renders.
function selectTasks(data: InfiniteData<TaskPage>) {
  return { items: data.pages.flatMap((page) => page.items), total: data.pages[0]?.total ?? 0 };
}

/**
 * Tasks matching a query, a page (the API's max size) at a time. Views show
 * what is loaded and offer the next page, so large projects stay fast.
 */
export function useTaskSearch(workspaceId: string, scope: TaskScope, query: Omit<ResourceQuery, 'page' | 'pageSize'>, enabled = true) {
  // The first page supplies the total. Encoded queries can override ordering, so keep them on numbered pages.
  const manualList = Boolean(scope.listId && !query.where && !query.sort?.length);
  return useInfiniteQuery({
    queryKey: queryKeys.taskSearch(workspaceId, { ...scope, ...query }),
    queryFn: async ({ pageParam: { page, after } }): Promise<TaskPage> => {
      const pageSize = PAGE_SIZE_MAX;
      if (scope.listId && after) {
        const window = await tasksApi.window(workspaceId, scope.listId, scope.spaceId ?? null, { ...query, pageSize }, after);
        return { ...window, page, pageSize, total: after.total };
      }
      return tasksApi.search(workspaceId, scope, { ...query, page, pageSize });
    },
    initialPageParam: { page: 1 } as PageParam,
    getNextPageParam: (last) => nextPage(last, manualList),
    select: selectTasks,
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** One page of a list's tasks (kept for simple callers). */
export function useTasks(workspaceId: string, listId: string, filters: { search?: string } = {}) {
  const query = { ...filters, pageSize: PAGE_SIZE_MAX };
  return useQuery({
    queryKey: queryKeys.tasks(workspaceId, listId, query),
    queryFn: () => tasksApi.search(workspaceId, { listId }, query),
    placeholderData: keepPreviousData,
  });
}

/** The full task. Opens at once with the copy a list or board already has, then fills in. */
export function useTask(workspaceId: string, taskId: string | undefined) {
  const queryClient = useQueryClient();
  return useQuery<TaskResponse>({
    ...taskQuery(workspaceId, taskId ?? ''),
    enabled: Boolean(taskId),
    placeholderData: () => (taskId ? findCachedTask(queryClient, workspaceId, taskId) : undefined),
  });
}

export function taskQuery(workspaceId: string, taskId: string) {
  return { queryKey: queryKeys.task(workspaceId, taskId), queryFn: () => tasksApi.get(workspaceId, taskId) };
}

/** A space's statuses in workflow order. Every list in the space shares them. */
export function useStatuses(workspaceId: string, spaceId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.statuses(workspaceId, spaceId ?? ''),
    queryFn: () => tasksApi.statuses(workspaceId, spaceId as string),
    enabled: Boolean(spaceId),
    staleTime: 5 * 60_000,
  });
}

export function useSubtasks(workspaceId: string, taskId: string) {
  return useQuery({ queryKey: queryKeys.subtasks(workspaceId, taskId), queryFn: () => tasksApi.subtasks(workspaceId, taskId) });
}

export function useTaskRelations(workspaceId: string, taskId: string) {
  return useQuery({ queryKey: queryKeys.taskRelations(workspaceId, taskId), queryFn: () => tasksApi.relations(workspaceId, taskId) });
}

export function useTaskActivity(workspaceId: string, taskId: string, enabled = true) {
  return useQuery({ queryKey: queryKeys.taskActivity(workspaceId, taskId), queryFn: () => tasksApi.activity(workspaceId, taskId), enabled });
}

export function useTaskWatchers(workspaceId: string, taskId: string) {
  return useQuery({ queryKey: queryKeys.taskWatchers(workspaceId, taskId), queryFn: () => tasksApi.watchers(workspaceId, taskId) });
}
