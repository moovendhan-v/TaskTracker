import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/lib/query-keys';

export function useRefreshTaskLocation(workspaceId: string) {
  const cache = useQueryClient();
  return () => Promise.all(
    [
      queryKeys.tasksRoot(workspaceId),
      queryKeys.sprintsRoot(workspaceId),
      queryKeys.spaceCounts(workspaceId),
      queryKeys.dashboardRoot(workspaceId),
      queryKeys.lists(workspaceId),
    ].map((queryKey) => cache.invalidateQueries({ queryKey })),
  );
}
