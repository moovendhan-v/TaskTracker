import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { WorkspaceEventsDocument } from '@taskflow/sdk';
import { realtime } from '@/core/api/realtime-client';
import { keysToRefresh } from './invalidations';
import { liveEvents } from './live-events';

/** How long a burst of live events is collected before the affected views refresh (once). */
export const REFRESH_BATCH_MS = 150;

/**
 * Keeps a workspace's views fresh while it is open: every change someone makes
 * arrives over the WebSocket and refreshes the affected queries. Events carry ids
 * only, so the refetch goes through the normal, permission-checked API.
 * `onNotification` runs when the signed-in user gets a new notification.
 */
export function useWorkspaceEvents(workspaceId: string, onNotification: () => void): void {
  const queryClient = useQueryClient();
  const notify = useRef(onNotification);
  useEffect(() => {
    notify.current = onNotification;
  });

  useEffect(() => {
    // Events come in bursts (a bulk edit sends one per task). Their keys are collected and refreshed
    // once per burst, and a refresh already on its way is not cancelled and restarted.
    const pending = new Map<string, QueryKey>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = () => {
      timer = undefined;
      for (const queryKey of pending.values()) void queryClient.invalidateQueries({ queryKey }, { cancelRefetch: false });
      pending.clear();
    };
    const unsubscribe = realtime.subscribe(WorkspaceEventsDocument, { workspaceId }, {
      next: ({ workspaceEvents: event }) => {
        // Our own changes are refreshed too: the same person may have the workspace open in another tab.
        for (const queryKey of keysToRefresh(workspaceId, event.entityType)) pending.set(JSON.stringify(queryKey), queryKey);
        timer ??= setTimeout(flush, REFRESH_BATCH_MS);
        if (event.type === 'notification.created') notify.current();
        liveEvents.emit(workspaceId, event);
      },
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [workspaceId, queryClient]);
}
