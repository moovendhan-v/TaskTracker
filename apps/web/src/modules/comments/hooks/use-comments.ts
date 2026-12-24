import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CommentResponse } from '@taskflow/shared-types';
import { toast } from '@/components/ui/sonner';
import { getErrorMessage } from '@/lib/errors';
import { optimisticAdd, optimisticPatch, optimisticRemove, pendingId } from '@/lib/optimistic';
import { queryKeys } from '@/lib/query-keys';
import { commentsApi } from '../api/comments.api';

export function useComments(workspaceId: string, taskId: string) {
  return useQuery({ queryKey: queryKeys.comments(workspaceId, taskId), queryFn: () => commentsApi.list(workspaceId, taskId) });
}

/** Who is writing, so a comment can show under their name before the server answers. */
export interface CommentAuthor {
  id: string;
  name: string;
}

/**
 * Optimistic: a comment shows at once (with a pending id: "Sending…"), edits and deletes apply at
 * once, and each is undone, with the reason, if the server refuses it.
 */
export function useCommentMutations(workspaceId: string, taskId: string) {
  const queryClient = useQueryClient();
  const key = queryKeys.comments(workspaceId, taskId);
  const invalidate = () => queryClient.invalidateQueries({ queryKey: key });
  const failed = (error: unknown, _variables: unknown, undo?: () => void) => {
    undo?.();
    toast.error(getErrorMessage(error));
  };
  return {
    create: useMutation({
      mutationFn: ({ body }: { body: string; author?: CommentAuthor }) => commentsApi.create(workspaceId, taskId, { body }),
      onMutate: ({ body, author }) => {
        const now = new Date().toISOString();
        const comment: CommentResponse = { id: pendingId(), taskId, authorId: author?.id ?? '', authorName: author?.name ?? 'You', body, agent: null, createdAt: now, updatedAt: now };
        return optimisticAdd(queryClient, key, comment);
      },
      onError: failed,
      onSettled: invalidate,
    }),
    update: useMutation({
      mutationFn: ({ commentId, body }: { commentId: string; body: string }) => commentsApi.update(workspaceId, commentId, { body }),
      onMutate: ({ commentId, body }) => optimisticPatch<CommentResponse>(queryClient, key, commentId, (comment) => ({ ...comment, body })),
      onError: failed,
      onSettled: invalidate,
    }),
    remove: useMutation({
      mutationFn: (commentId: string) => commentsApi.remove(workspaceId, commentId),
      onMutate: (commentId) => optimisticRemove<CommentResponse>(queryClient, key, commentId),
      onError: failed,
      onSettled: invalidate,
    }),
  };
}
