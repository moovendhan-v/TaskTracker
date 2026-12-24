import { MessageSquareIcon, TrashIcon } from 'lucide-react';
import { useState } from 'react';
import { COMMENT_BODY_MAX, type Permission } from '@taskflow/shared-types';
import { AgentBadge } from '@/components/common/agent-badge';
import { UserAvatar } from '@/components/common/user-avatar';
import { Button } from '@/components/ui/button';
import { useCurrentUser } from '@/core/auth/use-current-user';
import { formatLongDate } from '@/lib/dates';
import { isPending } from '@/lib/optimistic';
import { cn } from '@/lib/cn';
import { usePermissions } from '@/modules/workspaces';
import { namesToTokens, type Person } from '@/lib/mentions';
import { useCommentMutations, useComments } from '../hooks/use-comments';
import { CommentBody, MentionTextarea } from './comment-mentions';

interface CommentThreadProps {
  workspaceId: string;
  taskId: string;
  /** The task's space, so the caller's space limits apply. */
  spaceId: string;
  /** Show the "Comments" heading; off when the caller already labels the thread (e.g. a tab). */
  heading?: boolean;
}

/** Comments are plain text and rendered as text (whitespace-pre-wrap), so no HTML from users reaches the DOM. @mentions show as names and notify the person. */
export function CommentThread({ workspaceId, taskId, spaceId, heading = true }: CommentThreadProps) {
  const [draft, setDraft] = useState('');
  const [people, setPeople] = useState<Person[]>([]);
  const { data: comments = [] } = useComments(workspaceId, taskId);
  const { data: me } = useCurrentUser();
  const { canIn } = usePermissions(workspaceId);
  const can = (permission: Permission) => canIn(spaceId, permission);
  const mutations = useCommentMutations(workspaceId, taskId);

  function submit(event?: { preventDefault: () => void }) {
    event?.preventDefault();
    if (!draft.trim()) return;
    // Picked @names go to the server as mention tokens. The comment shows at once ("Sending…") and
    // the box clears; if the server refuses it, the comment goes and the text comes back to try again.
    const text = draft;
    const picked = people;
    setDraft('');
    setPeople([]);
    mutations.create.mutate(
      { body: namesToTokens(text.trim(), picked), author: me ? { id: me.id, name: me.name } : undefined },
      {
        onError: () => {
          setDraft((current) => current || text);
          setPeople((current) => (current.length ? current : picked));
        },
      },
    );
  }

  return (
    <section className="grid gap-4">
      {heading ? (
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <MessageSquareIcon className="size-4 text-muted-foreground" /> Comments
          <span className="text-xs font-normal text-muted-foreground">{comments.length}</span>
        </h3>
      ) : null}
      <ol className="grid gap-3">
        {comments.map((comment) => (
          <li key={comment.id} id={`comment-${comment.id}`} className="group" aria-busy={isPending(comment) || undefined}>
            <div className={cn('min-w-0 rounded-lg border bg-background p-3', isPending(comment) && 'opacity-60')}>
              <div className="flex items-center gap-2 text-xs">
                <UserAvatar name={comment.authorName} className="size-[22px] text-[9px]" />
                <span className="text-sm font-semibold">{comment.authorName}</span>
                <AgentBadge agent={comment.agent} />
                <span className="text-muted-foreground">{isPending(comment) ? 'Sending…' : formatLongDate(comment.createdAt)}</span>
                <span className="flex-1" />
                {!isPending(comment) && (comment.authorId === me?.id || can('task.delete')) ? (
                  <button
                    type="button"
                    onClick={() => mutations.remove.mutate(comment.id)}
                    className="text-muted-foreground opacity-0 transition hover:text-destructive group-hover:opacity-100 focus-visible:opacity-100"
                    aria-label="Delete comment"
                  >
                    <TrashIcon className="size-3.5" />
                  </button>
                ) : null}
              </div>
              <CommentBody workspaceId={workspaceId} body={comment.body} />
            </div>
          </li>
        ))}
      </ol>
      {can('task.update') ? (
        <form onSubmit={submit} className="grid gap-2">
          <MentionTextarea
            workspaceId={workspaceId}
            value={draft}
            onChange={setDraft}
            people={people}
            onPeopleChange={setPeople}
            onSubmit={() => submit()}
            maxLength={COMMENT_BODY_MAX}
            placeholder="Write a comment… (@ to mention someone)"
            aria-label="New comment"
            rows={3}
            className="resize-none bg-background"
          />
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-muted-foreground">⌘/Ctrl + Enter to send</span>
            <Button type="submit" size="sm" disabled={!draft.trim()}>
              Comment
            </Button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
