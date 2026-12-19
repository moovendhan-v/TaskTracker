import { useState } from 'react';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { CalendarClockIcon } from 'lucide-react';
import type { TaskResponse } from '@taskflow/shared-types';
import { Button } from '@/components/ui/button';
import { useCurrentUser } from '@/core/auth/use-current-user';
import { formatDueDay, shiftDay, today } from '@/lib/days';
import { getErrorMessage } from '@/lib/errors';
import { useMemberName } from '@/modules/members';
import { usePermissions } from '@/modules/workspaces';
import { exceptionsApi } from '../../api/exceptions.api';

const labels: Record<string, string> = { approve: 'Approved', renew: 'Renewed', retire: 'Retired', permanent: 'Made permanent' };
const keys = (w: string) => ['task-exceptions', w] as const;

export function ExceptionReviews({ workspaceId, open }: { workspaceId: string; open: (id: string) => void }) {
  const q = useQuery({ queryKey: [...keys(workspaceId), 'reviews'], queryFn: () => exceptionsApi.reviews(workspaceId) });
  if (q.isError) return <p role="alert">Exception reviews could not be loaded.</p>;
  if (!q.data?.length) return null;
  return (
    <section className="grid gap-2 rounded-xl border bg-card p-4">
      <h2 className="flex items-center gap-2 font-semibold">
        <CalendarClockIcon className="size-4 text-primary" />
        Exceptions to review
      </h2>
      {q.data.map((r) => (
        <button
          className="flex items-center justify-between gap-3 text-left text-sm hover:underline"
          key={r.taskId}
          onClick={() => open(r.taskId)}
        >
          {r.title}
          <span className="text-muted-foreground">
            {r.expiry < today() ? 'Expired' : 'Expires'} {formatDueDay(r.expiry)}
          </span>
        </button>
      ))}
    </section>
  );
}

export function TaskException({ workspaceId, task }: { workspaceId: string; task: TaskResponse }) {
  const cache = useQueryClient();
  const key = [...keys(workspaceId), task.id];
  const q = useQuery({ queryKey: key, queryFn: () => exceptionsApi.history(workspaceId, task.id) });
  const { canIn } = usePermissions(workspaceId);
  const me = useCurrentUser().data;
  const name = useMemberName(workspaceId);
  const owner = task.assigneeId ?? task.createdById;
  const [action, setAction] = useState('');
  const [reason, setReason] = useState('');
  const [date, setDate] = useState('');
  const latest = q.data?.[0];
  const [version, setVersion] = useState(0);
  const change = useMutation({
    mutationFn: () => exceptionsApi.change(workspaceId, task.id, { action, reason: reason.trim(), version, expiry: dated ? date : null }),
    onSuccess: async () => {
      setAction('');
      await cache.invalidateQueries({ queryKey: keys(workspaceId) });
    },
    onError: () => {
      void q.refetch();
    },
  });
  const dated = action === 'approve' || action === 'renew';
  const start = (next: string) => {
    setAction(next);
    setReason('');
    setDate('');
    setVersion(latest?.version ?? 0);
    change.reset();
  };
  if (q.isError) return <p role="alert">Temporary exception history could not be loaded.</p>;
  if (!q.data) return null;
  const edit = canIn(task.spaceId, 'task.update');
  if (!latest && !action)
    return edit ? (
      <Button className="justify-self-start" variant="ghost" size="sm" onClick={() => start('approve')}>
        <CalendarClockIcon />
        Record a temporary exception
      </Button>
    ) : null;
  return (
    <section aria-label="Temporary exception" className="grid gap-3 rounded-xl border bg-card p-5">
      <h3 className="flex items-center gap-2 font-semibold">
        <CalendarClockIcon className="size-4 text-primary" />
        Temporary exception
      </h3>
      <p className="text-xs text-muted-foreground">
        Cleanup owner · {name(owner)}
        {latest &&
          ' · ' +
            (latest.expiry ? (latest.expiry < today() ? 'Expired ' : 'Expires ') + formatDueDay(latest.expiry) : labels[latest.action])}
      </p>
      {latest && (
        <ol className="grid gap-2 border-l-2 border-primary/30 pl-3">
          {q.data.map((entry) => (
            <li key={entry.version} className="text-sm">
              <strong>{labels[entry.action]}</strong> · {entry.actorName} · {formatDueDay(entry.createdAt.slice(0, 10))}
              {entry.expiry && ' · until ' + formatDueDay(entry.expiry)}
              <p>{entry.reason}</p>
            </li>
          ))}
        </ol>
      )}
      {!action && latest?.expiry && edit && me?.id === owner && (
        <div className="flex flex-wrap gap-2">
          {[
            ['renew', 'Renew'],
            ['retire', 'Retire'],
            ['permanent', 'Make permanent'],
          ].map(([v, label]) => (
            <Button key={v} size="sm" variant="outline" onClick={() => start(v!)}>
              {label}
            </Button>
          ))}
        </div>
      )}
      {action && (
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (reason.trim() && !change.isPending) change.mutate();
          }}
        >
          <label className="grid gap-1 text-sm">
            Reason
            <textarea
              className="rounded border bg-background p-2"
              required
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          {dated && (
            <label className="grid gap-1 text-sm">
              Expiry date
              <input
                className="w-fit rounded border bg-background p-2"
                type="date"
                required
                value={date}
                min={latest?.expiry && latest.expiry >= today() ? shiftDay(latest.expiry, 1) : today()}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
          )}
          {change.isError && <p role="alert">{getErrorMessage(change.error)}</p>}
          <div className="flex gap-2">
            <Button size="sm" type="submit" disabled={!reason.trim() || change.isPending || (dated && !date)}>
              {
                {
                  approve: 'Approve exception',
                  renew: 'Save renewal',
                  retire: 'Confirm retirement',
                  permanent: 'Confirm permanent exception',
                }[action]
              }
            </Button>
            <Button variant="ghost" size="sm" disabled={change.isPending} onClick={() => setAction('')}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
