import { useDeferredValue, useState } from 'react';
import { DOC_TITLE_MAX } from '@taskflow/shared-types';
import { Modal } from '@/components/kit/modal';
import { Button } from '@/components/ui/button';
import { useMembers } from '@/modules/members';
import { useTaskSearch } from '@/modules/tasks';
import { EVENT_PREFIX, localToday, type EventPlan } from './calendar-model';

interface Props {
  workspaceId: string;
  title: string;
  plan?: EventPlan;
  names: Map<string, string>;
  busy: boolean;
  close: () => void;
  save: (title: string, plan: EventPlan) => void;
}
export function EventEditor({ workspaceId, title, plan, names, busy, close, save }: Props) {
  const [name, setName] = useState(title);
  const [date, setDate] = useState(plan?.date ?? localToday());
  const [owner, setOwner] = useState(plan?.owner ?? '');
  const [items, setItems] = useState(plan?.prerequisites ?? []);
  const [labels, setLabels] = useState(names);
  const [search, setSearch] = useState('');
  const term = useDeferredValue(search.trim());
  const results = useTaskSearch(workspaceId, {}, { search: term }, term.length >= 2);
  const members = useMembers(workspaceId);
  const field = 'mt-1 block w-full rounded-md border bg-background px-3 py-2';
  return (
    <Modal
      open
      title={plan ? 'Edit event' : 'New event'}
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <form
        className="grid gap-4 p-5 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim() && !busy) save(name.trim(), { date, owner, prerequisites: items });
        }}
      >
        <label>
          Event name
          <input
            className={field}
            required
            maxLength={DOC_TITLE_MAX - EVENT_PREFIX.length}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label>
            Event date
            <input type="date" required className={field} value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label>
            Accountable person
            <select className={field} value={owner} onChange={(e) => setOwner(e.target.value)}>
              <option value="">Unassigned</option>
              {owner && !members.data?.some((m) => m.userId === owner) && <option value={owner}>Current owner</option>}
              {members.data?.map((member) => (
                <option key={member.userId} value={member.userId}>
                  {member.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <fieldset className="grid gap-2">
          <legend className="font-semibold">Prerequisites</legend>
          {items.map((item) => (
            <div className="flex flex-wrap items-center gap-2 rounded-md border p-2" key={item.taskId}>
              <span className="min-w-28 flex-1">{labels.get(item.taskId) ?? 'Unavailable task'}</span>
              <label>
                <input
                  aria-label="Days before event"
                  type="number"
                  min={0}
                  max={3650}
                  required
                  className="w-16 rounded border bg-background p-1"
                  value={item.days}
                  onChange={(e) => setItems(items.map((i) => (i === item ? { ...i, days: Number(e.target.value) } : i)))}
                />{' '}
                days before
              </label>
              <button type="button" className="text-muted-foreground underline" onClick={() => setItems(items.filter((i) => i !== item))}>
                Remove
              </button>
            </div>
          ))}
          {items.length < 25 && (
            <label>
              Find a task
              <input
                className={field}
                value={search}
                placeholder="Search tasks across spaces"
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
          )}
          {items.length < 25 && term.length >= 2 && (
            <div className="max-h-44 overflow-auto rounded-md border p-1">
              {results.isError
                ? 'Task search unavailable'
                : results.isFetching
                  ? 'Searching…'
                  : !results.data?.items.length
                    ? 'No matching tasks'
                    : null}
              {results.data?.items
                .filter((t) => !items.some((i) => i.taskId === t.id))
                .map((t) => (
                  <button
                    type="button"
                    key={t.id}
                    className="block w-full rounded p-2 text-left hover:bg-muted"
                    onClick={() => {
                      setItems([...items, { taskId: t.id, days: 0 }]);
                      setLabels(new Map(labels).set(t.id, t.title));
                      setSearch('');
                    }}
                  >
                    #{t.number} {t.title}
                  </button>
                ))}
              {results.hasNextPage && (
                <button type="button" onClick={() => void results.fetchNextPage()}>
                  More tasks
                </button>
              )}
            </div>
          )}
        </fieldset>
        <Button className="justify-self-end" disabled={busy || !name.trim()} type="submit">
          Save event
        </Button>
      </form>
    </Modal>
  );
}
