import { queryOptions, useQuery } from '@tanstack/react-query';
import { tasksApi } from '@/modules/tasks';

export const taskByNumberQuery = (workspaceId: string, number: number) =>
  queryOptions({
    queryKey: ['workspaces', workspaceId, 'tasks', 'by-number', number],
    queryFn: () => tasksApi.byNumber(workspaceId, number),
    staleTime: 30_000,
    retry: false,
  });

/** One task by its number, with the reader's own access; a task they can't see is simply "not available". */
export const useTaskByNumber = (workspaceId: string, number: number) => useQuery(taskByNumberQuery(workspaceId, number));
