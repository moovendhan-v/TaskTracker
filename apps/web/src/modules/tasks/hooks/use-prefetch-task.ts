import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { queryKeys } from '@/lib/query-keys';
import { commentsApi } from '@/modules/comments';
import { checklistApi } from '../api/attachments.api';
import { tasksApi } from '../api/tasks.api';
import { checklistKey } from '../components/detail/task-checklist';
import { taskQuery } from './use-tasks';

/** How long the pointer rests on a task before its panel is loaded, so passing over rows costs nothing. */
const HOVER_INTENT_MS = 120;
/** Prefetched data counts as fresh this long: opening the task within it makes no request. */
const PREFETCH_FRESH_MS = 30_000;

/**
 * Handlers for a task row or card: resting the pointer on it (or focusing it) loads what its panel
 * shows (the task, subtasks, relations, checklist and comments), so opening it is instant.
 */
export function usePrefetchTask(workspaceId: string, taskId: string) {
  const queryClient = useQueryClient();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const prefetch = () => {
    const fresh = { staleTime: PREFETCH_FRESH_MS };
    void queryClient.prefetchQuery({ ...taskQuery(workspaceId, taskId), ...fresh });
    void queryClient.prefetchQuery({ queryKey: queryKeys.subtasks(workspaceId, taskId), queryFn: () => tasksApi.subtasks(workspaceId, taskId), ...fresh });
    void queryClient.prefetchQuery({ queryKey: queryKeys.taskRelations(workspaceId, taskId), queryFn: () => tasksApi.relations(workspaceId, taskId), ...fresh });
    void queryClient.prefetchQuery({ queryKey: checklistKey(workspaceId, taskId), queryFn: () => checklistApi.list(workspaceId, taskId), ...fresh });
    void queryClient.prefetchQuery({ queryKey: queryKeys.comments(workspaceId, taskId), queryFn: () => commentsApi.list(workspaceId, taskId), ...fresh });
  };
  const start = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(prefetch, HOVER_INTENT_MS);
  };
  const cancel = () => clearTimeout(timer.current);
  return { onPointerEnter: start, onPointerLeave: cancel, onFocus: start };
}
