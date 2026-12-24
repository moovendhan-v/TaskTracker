import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { NotificationResponse } from '@taskflow/shared-types';
import { notify } from '@/components/kit/notify';
import { queryKeys } from '@/lib/query-keys';
import { inboxApi, type InboxView } from '../api/inbox.api';

export function useNotifications(workspaceId: string, view: InboxView | boolean) {
  const filter: InboxView = typeof view === 'boolean' ? { unreadOnly: view } : view;
  return useQuery({
    queryKey: queryKeys.notifications(workspaceId, filter),
    queryFn: () => inboxApi.list(workspaceId, filter),
    placeholderData: (previous) => previous,
    // Snoozed items come back on their own; a minute's lag is fine.
    refetchInterval: 60_000,
  });
}

/** Kept fresh by live events; refetching on focus covers a dropped connection. */
export function useUnreadCount(workspaceId: string) {
  return useQuery({ queryKey: queryKeys.unreadNotifications(workspaceId), queryFn: () => inboxApi.unreadCount(workspaceId) });
}

/**
 * Read state changes show at once: items turn read and the unread badge drops before the server
 * answers. On a refusal the lists are put back and refetched.
 */
export function useInboxMutations(workspaceId: string) {
  const queryClient = useQueryClient();
  const root = queryKeys.notificationsRoot(workspaceId);
  const refresh = () => queryClient.invalidateQueries({ queryKey: root });
  const markLocally = async (ids: ReadonlySet<string> | 'all') => {
    await queryClient.cancelQueries({ queryKey: root });
    const before = queryClient.getQueriesData({ queryKey: root });
    const now = new Date().toISOString();
    let newlyRead = 0;
    queryClient.setQueriesData<{ items: NotificationResponse[] }>({ queryKey: [...root, 'list'] }, (page) =>
      page && {
        ...page,
        items: page.items.map((item) => {
          if (item.readAt || (ids !== 'all' && !ids.has(item.id))) return item;
          newlyRead += 1;
          return { ...item, readAt: now };
        }),
      },
    );
    queryClient.setQueryData<number>(queryKeys.unreadNotifications(workspaceId), (count) => (count === undefined ? count : ids === 'all' ? 0 : Math.max(0, count - newlyRead)));
    return () => before.forEach(([key, data]) => queryClient.setQueryData(key, data));
  };
  const failed = (error: unknown, _variables: unknown, undo?: () => void) => {
    undo?.();
    notify.error(error);
  };
  return {
    markRead: useMutation({
      mutationFn: (ids: string[]) => inboxApi.markRead(workspaceId, ids),
      onMutate: (ids) => markLocally(new Set(ids)),
      onError: failed,
      onSettled: refresh,
    }),
    markAllRead: useMutation({ mutationFn: () => inboxApi.markAllRead(workspaceId), onMutate: () => markLocally('all'), onError: failed, onSettled: refresh }),
    snooze: useMutation({ mutationFn: ({ ids, until }: { ids: string[]; until: Date | null }) => inboxApi.snooze(workspaceId, ids, until), onSuccess: refresh }),
  };
}
