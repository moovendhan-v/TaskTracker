import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { CHAT_TYPING_TTL_MS } from '@taskflow/shared-types';
import { liveEvents } from '@/core/realtime/live-events';
import type { ChatMessagePage, ChatMessageResponse, ChatReactionSummary } from '@taskflow/shared-types';
import { useCurrentUser } from '@/core/auth/use-current-user';
import { pendingId } from '@/lib/optimistic';
import { queryKeys } from '@/lib/query-keys';
import { chatApi } from '../api/chat.api';

export const chatKeys = {
  channels: (workspaceId: string) => [...queryKeys.chatRoot(workspaceId), 'channels'] as const,
  search: (workspaceId: string, query: string) => [...queryKeys.chatRoot(workspaceId), 'search', query] as const,
  browse: (workspaceId: string, search: string) => [...queryKeys.chatRoot(workspaceId), 'browse', search] as const,
  channel: (workspaceId: string, channelId: string) => [...queryKeys.chatRoot(workspaceId), 'channel', channelId] as const,
  members: (workspaceId: string, channelId: string) => [...queryKeys.chatRoot(workspaceId), 'members', channelId] as const,
  messages: (workspaceId: string, channelId: string) => [...queryKeys.chatRoot(workspaceId), 'messages', channelId] as const,
  message: (workspaceId: string, messageId: string) => [...queryKeys.chatRoot(workspaceId), 'message', messageId] as const,
  thread: (workspaceId: string, messageId: string) => [...queryKeys.chatRoot(workspaceId), 'thread', messageId] as const,
  retention: (workspaceId: string) => [...queryKeys.chatRoot(workspaceId), 'retention'] as const,
};

export function useChatChannels(workspaceId: string, enabled = true) {
  return useQuery({ queryKey: chatKeys.channels(workspaceId), queryFn: () => chatApi.channels(workspaceId), enabled, staleTime: 15_000 });
}

/** Unread top-level messages across your unmuted channels, for the rail and side panel. */
export function useChatUnread(workspaceId: string, enabled: boolean): number {
  const { data = [] } = useChatChannels(workspaceId, enabled);
  return data.reduce((sum, channel) => sum + (channel.muted ? 0 : channel.unreadCount), 0);
}

export function useBrowseChannels(workspaceId: string, search: string, enabled: boolean) {
  return useQuery({ queryKey: chatKeys.browse(workspaceId, search), queryFn: () => chatApi.browse(workspaceId, search.trim() || null), enabled });
}

export function useChatChannel(workspaceId: string, channelId: string | undefined) {
  return useQuery({ queryKey: chatKeys.channel(workspaceId, channelId ?? ''), queryFn: () => chatApi.channel(workspaceId, channelId!), enabled: Boolean(channelId), retry: false });
}

export function useChatMembers(workspaceId: string, channelId: string, enabled: boolean) {
  return useQuery({ queryKey: chatKeys.members(workspaceId, channelId), queryFn: () => chatApi.members(workspaceId, channelId), enabled });
}

/** Top-level messages, oldest first, with older pages loaded on demand. */
export function useChatMessages(workspaceId: string, channelId: string) {
  const query = useInfiniteQuery({
    queryKey: chatKeys.messages(workspaceId, channelId),
    queryFn: ({ pageParam }) => chatApi.messages(workspaceId, channelId, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.cursor,
    retry: false,
  });
  const messages = (query.data?.pages ?? []).flatMap((page) => page.items).reverse();
  return { ...query, messages };
}

export function useChatMessage(workspaceId: string, messageId: string | undefined) {
  return useQuery({ queryKey: chatKeys.message(workspaceId, messageId ?? ''), queryFn: () => chatApi.message(workspaceId, messageId!), enabled: Boolean(messageId), retry: false });
}

export function useChatThread(workspaceId: string, messageId: string | undefined) {
  return useQuery({ queryKey: chatKeys.thread(workspaceId, messageId ?? ''), queryFn: () => chatApi.thread(workspaceId, messageId!), enabled: Boolean(messageId), retry: false });
}

export function useChatMutations(workspaceId: string) {
  const queryClient = useQueryClient();
  const { data: me } = useCurrentUser();
  const root = queryKeys.chatRoot(workspaceId);
  const refresh = () => queryClient.invalidateQueries({ queryKey: root });

  /**
   * Changes one message wherever it is cached (channel feeds, threads, a single message) at once.
   * Returns an undo that puts the chat caches back, for when the server refuses the change.
   */
  const patchMessage = async (messageId: string, patch: (message: ChatMessageResponse) => ChatMessageResponse) => {
    await queryClient.cancelQueries({ queryKey: root });
    const before = queryClient.getQueriesData({ queryKey: root });
    const items = (list: ChatMessageResponse[]) => list.map((message) => (message.id === messageId ? patch(message) : message));
    queryClient.setQueriesData({ queryKey: root }, (data: unknown) => {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return data;
      if ('pages' in data) return { ...(data as InfiniteData<ChatMessagePage>), pages: (data as InfiniteData<ChatMessagePage>).pages.map((page) => ({ ...page, items: items(page.items) })) };
      if ('items' in data && Array.isArray((data as ChatMessagePage).items)) return { ...(data as ChatMessagePage), items: items((data as ChatMessagePage).items) };
      if ((data as ChatMessageResponse).id === messageId && 'reactions' in data) return patch(data as ChatMessageResponse);
      return data;
    });
    return () => before.forEach(([key, data]) => queryClient.setQueryData(key, data));
  };
  const failed = (_error: unknown, _variables: unknown, undo?: () => void) => undo?.();

  /** Your message in its feed or thread at once, with a pending id ("Sending…"); dropped if refused. */
  const placePending = async (input: { channelId: string; body: string; parentId?: string | null }) => {
    const now = new Date().toISOString();
    const message: ChatMessageResponse = {
      id: pendingId(), channelId: input.channelId, parentId: input.parentId ?? null, authorId: me?.id ?? null, authorName: me?.name ?? null, kind: 'user',
      body: input.body, taskId: null, replyCount: 0, lastReplyAt: null, editedAt: null, deleted: false, createdAt: now, reactions: [], attachments: [],
    };
    const key = input.parentId ? chatKeys.thread(workspaceId, input.parentId) : chatKeys.messages(workspaceId, input.channelId);
    await queryClient.cancelQueries({ queryKey: key });
    if (input.parentId) {
      queryClient.setQueryData<ChatMessagePage>(key, (page) => (page ? { ...page, items: [...page.items, message] } : page));
    } else {
      queryClient.setQueryData<InfiniteData<ChatMessagePage, string | null>>(key, (data) =>
        data && data.pages[0] ? { ...data, pages: [{ ...data.pages[0], items: [message, ...data.pages[0].items] }, ...data.pages.slice(1)] } : data,
      );
    }
    return () => {
      const drop = (list: ChatMessageResponse[]) => list.filter((item) => item.id !== message.id);
      queryClient.setQueryData<ChatMessagePage>(chatKeys.thread(workspaceId, input.parentId ?? ''), (page) => (page ? { ...page, items: drop(page.items) } : page));
      queryClient.setQueryData<InfiniteData<ChatMessagePage, string | null>>(chatKeys.messages(workspaceId, input.channelId), (data) =>
        data ? { ...data, pages: data.pages.map((page) => ({ ...page, items: drop(page.items) })) } : data,
      );
    };
  };

  /** Shows your message straight away; the refetch that follows brings in anything else. */
  const placeSent = (message: ChatMessageResponse) => {
    if (message.parentId) {
      queryClient.setQueryData<ChatMessagePage>(chatKeys.thread(workspaceId, message.parentId), (page) =>
        page ? { ...page, items: [...page.items.filter((item) => item.id !== message.id), message] } : page,
      );
      return;
    }
    queryClient.setQueryData<InfiniteData<ChatMessagePage, string | null>>(chatKeys.messages(workspaceId, message.channelId), (data) =>
      data && data.pages[0]
        ? { ...data, pages: [{ ...data.pages[0], items: [message, ...data.pages[0].items.filter((item) => item.id !== message.id)] }, ...data.pages.slice(1)] }
        : data,
    );
  };

  const settle = { onSettled: refresh };
  return {
    // Text messages show at once; messages with files keep the composer's upload progress until sent.
    send: useMutation({
      mutationFn: (input: { channelId: string; body: string; parentId?: string | null; attachmentIds?: string[] }) => chatApi.send(workspaceId, input),
      onMutate: async (input) => (input.attachmentIds?.length ? () => undefined : placePending(input)),
      onSuccess: (message, _input, removePending) => {
        removePending?.();
        placeSent(message);
      },
      onError: failed,
      ...settle,
    }),
    edit: useMutation({
      mutationFn: ({ messageId, body }: { messageId: string; body: string }) => chatApi.edit(workspaceId, messageId, body),
      onMutate: ({ messageId, body }) => patchMessage(messageId, (message) => ({ ...message, body, editedAt: new Date().toISOString() })),
      onError: failed,
      ...settle,
    }),
    remove: useMutation({
      mutationFn: (messageId: string) => chatApi.remove(workspaceId, messageId),
      onMutate: (messageId) => patchMessage(messageId, (message) => ({ ...message, deleted: true, body: '', attachments: [], reactions: [] })),
      onError: failed,
      ...settle,
    }),
    createChannel: useMutation({ mutationFn: (input: Parameters<typeof chatApi.createChannel>[1]) => chatApi.createChannel(workspaceId, input), ...settle }),
    openDm: useMutation({ mutationFn: (userIds: string[]) => chatApi.openDm(workspaceId, userIds), ...settle }),
    updateChannel: useMutation({
      mutationFn: ({ channelId, ...input }: { channelId: string; name?: string; topic?: string }) => chatApi.updateChannel(workspaceId, channelId, input),
      ...settle,
    }),
    archive: useMutation({ mutationFn: ({ channelId, archived }: { channelId: string; archived: boolean }) => chatApi.archive(workspaceId, channelId, archived), ...settle }),
    join: useMutation({ mutationFn: (channelId: string) => chatApi.join(workspaceId, channelId), ...settle }),
    leave: useMutation({ mutationFn: (channelId: string) => chatApi.leave(workspaceId, channelId), ...settle }),
    addMembers: useMutation({ mutationFn: ({ channelId, userIds }: { channelId: string; userIds: string[] }) => chatApi.addMembers(workspaceId, channelId, userIds), ...settle }),
    removeMember: useMutation({ mutationFn: ({ channelId, userId }: { channelId: string; userId: string }) => chatApi.removeMember(workspaceId, channelId, userId), ...settle }),
    mute: useMutation({ mutationFn: ({ channelId, muted }: { channelId: string; muted: boolean }) => chatApi.mute(workspaceId, channelId, muted), ...settle }),
    markRead: useMutation({
      mutationFn: ({ channelId, at }: { channelId: string; at: string }) => chatApi.markRead(workspaceId, channelId, at),
      onSuccess: () => queryClient.invalidateQueries({ queryKey: chatKeys.channels(workspaceId) }),
    }),
    // Like a "like": the reaction toggles at once, and only goes back if the server refuses it.
    react: useMutation({
      mutationFn: ({ messageId, emoji }: { messageId: string; emoji: string }) => chatApi.react(workspaceId, messageId, emoji),
      onMutate: ({ messageId, emoji }) => patchMessage(messageId, (message) => ({ ...message, reactions: toggleReaction(message.reactions, emoji, me?.name ?? 'You') })),
      onError: failed,
      ...settle,
    }),
    createTask: useMutation({ mutationFn: (input: { messageId: string; listId: string; title?: string }) => chatApi.createTask(workspaceId, input), onSuccess: placeSent, ...settle }),
  };
}

/** Who else is typing in a channel right now (user ids), from live "typing" signals. */
export function useTypingIn(workspaceId: string, channelId: string, me: string): string[] {
  const [typing, setTyping] = useState<Record<string, number>>({});
  useEffect(
    () =>
      liveEvents.listen((eventWorkspace, event) => {
        if (eventWorkspace !== workspaceId || event.type !== 'chat_typing.updated' || event.entityId !== channelId || event.actorId === me) return;
        setTyping((current) => ({ ...current, [event.actorId]: Date.now() + CHAT_TYPING_TTL_MS }));
      }),
    [workspaceId, channelId, me],
  );
  // A new message from someone means they stopped typing.
  useEffect(
    () =>
      liveEvents.listen((eventWorkspace, event) => {
        if (eventWorkspace !== workspaceId || event.type !== 'chat_message.created') return;
        setTyping((current) => {
          if (!(event.actorId in current)) return current;
          const { [event.actorId]: _gone, ...rest } = current;
          return rest;
        });
      }),
    [workspaceId],
  );
  const active = Object.keys(typing).length > 0;
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      setTyping((current) => {
        const now = Date.now();
        const live = Object.fromEntries(Object.entries(current).filter(([, until]) => until > now));
        return Object.keys(live).length === Object.keys(current).length ? current : live;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [active]);
  return Object.keys(typing);
}

/** Message search; waits until there is something to search for. */
export function useChatSearch(workspaceId: string, query: string) {
  const trimmed = query.trim();
  return useQuery({
    queryKey: chatKeys.search(workspaceId, trimmed),
    queryFn: () => chatApi.search(workspaceId, trimmed, null),
    enabled: trimmed.length >= 2,
    staleTime: 10_000,
    placeholderData: (previous) => previous,
  });
}

/** How long the workspace keeps chat, in days (null: forever). */
export function useChatRetention(workspaceId: string, enabled = true) {
  return useQuery({ queryKey: chatKeys.retention(workspaceId), queryFn: () => chatApi.retention(workspaceId), enabled, staleTime: 5 * 60_000 });
}

/** Your reaction added to, or taken off, a message's summary, as the server will count it. */
export function toggleReaction(reactions: readonly ChatReactionSummary[], emoji: string, myName: string): ChatReactionSummary[] {
  const existing = reactions.find((reaction) => reaction.emoji === emoji);
  if (!existing) return [...reactions, { emoji, count: 1, mine: true, names: [myName] }];
  if (existing.mine) {
    return existing.count <= 1
      ? reactions.filter((reaction) => reaction !== existing)
      : reactions.map((reaction) => (reaction === existing ? { ...reaction, count: reaction.count - 1, mine: false, names: reaction.names.filter((name) => name !== myName) } : reaction));
  }
  return reactions.map((reaction) => (reaction === existing ? { ...reaction, count: reaction.count + 1, mine: true, names: [...reaction.names, myName].slice(0, 5) } : reaction));
}
