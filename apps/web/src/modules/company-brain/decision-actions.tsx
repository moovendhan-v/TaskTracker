import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { BookmarkIcon, CheckIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useCurrentUser } from '@/core/auth/use-current-user';
import { useCommentMutations } from '@/modules/comments';
import { useTaskWatchers, useTaskMutations } from '@/modules/tasks';
import { usePermissions } from '@/modules/workspaces';
import { DECISION_PREFIX, type DecisionTask } from './evidence';

export function DecisionActions({ workspaceId, task }: { workspaceId: string; task: DecisionTask }) {
  const { data: me } = useCurrentUser();
  const { data: watchers } = useTaskWatchers(workspaceId, task.id);
  const { watch } = useTaskMutations(workspaceId);
  const { create } = useCommentMutations(workspaceId, task.id);
  const { canIn } = usePermissions(workspaceId);
  const cache = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [update, setUpdate] = useState('');
  const following = Boolean(me && watchers?.includes(me.id));
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          aria-pressed={following}
          disabled={!me || !watchers || watch.isPending}
          onClick={() => watch.mutate({ taskId: task.id, watching: !following })}
        >
          {following ? <CheckIcon /> : <BookmarkIcon />}
          {following ? 'Following decision' : 'Follow decision'}
        </Button>
        {me && task.owners.includes(me.id) && canIn(task.spaceId, 'task.update') && (
          <Button size="sm" variant="ghost" aria-expanded={editing} onClick={() => setEditing(!editing)}>
            Update decision
          </Button>
        )}
      </div>
      {editing && (
        <form
          className="mt-3 grid gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!update.trim() || create.isPending) return;
            create.mutate({ body: DECISION_PREFIX + update.trim() }, {
              onSuccess: () => {
                setUpdate('');
                setEditing(false);
                void cache.invalidateQueries({ queryKey: ['company-brain', workspaceId] });
              },
            });
          }}
        >
          <label className="grid gap-1 text-xs font-medium">
            What changed?
            <textarea
              required
              maxLength={1000}
              className="rounded-md border bg-background p-2 text-sm"
              value={update}
              onChange={(e) => setUpdate(e.target.value)}
            />
          </label>
          <Button className="justify-self-start" size="sm" type="submit" disabled={!update.trim() || create.isPending}>
            Publish update
          </Button>
        </form>
      )}
    </div>
  );
}
