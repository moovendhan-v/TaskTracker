import { CalendarIcon, PlusIcon } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { parseQuickTask, TASK_TITLE_MAX, type CreateTaskRequest } from '@taskflow/shared-types';
import { cn } from '@/lib/cn';
import { dayToIso } from '@/lib/days';
import { PRIORITY_META, TYPE_META } from '../../lib/task-meta';
import { useTaskMutations } from '../../hooks/use-task-mutations';

interface QuickAddTaskProps {
  workspaceId: string;
  /** The list new tasks go in; without one, the space's first list. */
  listId?: string;
  spaceId?: string;
  /** Status for new tasks; the space's first status when left out. */
  statusId?: string;
  /** Other fields new tasks start with, e.g. the group's priority or assignee. */
  defaults?: Partial<CreateTaskRequest>;
  startOpen?: boolean;
  onClose?: () => void;
  className?: string;
}

/**
 * Inline "add a task" row with natural-language shorthand. Enter saves and
 * keeps the field open for the next one. Typing `!high`, `#bug` or `@tomorrow`
 * sets the priority, type and due date; a live preview shows what was parsed.
 * The server still validates every field.
 */
export function QuickAddTask({ workspaceId, listId, spaceId, statusId, defaults, startOpen = false, onClose, className }: QuickAddTaskProps) {
  const [editing, setOpen] = useState(startOpen);
  const setEditing = (open: boolean) => {
    setOpen(open);
    if (!open) onClose?.();
  };
  const [text, setText] = useState('');
  const { create } = useTaskMutations(workspaceId);

  const parsed = useMemo(() => parseQuickTask(text), [text]);
  const dueChip = parsed.recognized.find((token) => token.kind === 'due');

  function submit(event: FormEvent) {
    event.preventDefault();
    const name = parsed.title.trim();
    if (!name) {
      // Nothing but tokens (or nothing at all): close only when the field is empty.
      if (!text.trim()) setEditing(false);
      return;
    }
    create.mutate(
      {
        listId,
        spaceId,
        body: {
          ...defaults,
          title: name,
          ...(parsed.priority && { priority: parsed.priority }),
          ...(parsed.type && { type: parsed.type }),
          ...(parsed.dueDate && { dueDate: dayToIso(parsed.dueDate) }),
          ...(statusId && { statusId }),
        },
      },
      { onSuccess: () => setText('') },
    );
  }

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        className={cn('flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground', className)}
      >
        <PlusIcon className="size-4" /> Add task
      </button>
    );
  }

  const hasPreview = parsed.recognized.length > 0;

  return (
    <form onSubmit={submit} className={cn('px-1 py-1', className)}>
      <input
        autoFocus
        value={text}
        maxLength={TASK_TITLE_MAX}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => !text.trim() && setEditing(false)}
        onKeyDown={(event) => event.key === 'Escape' && setEditing(false)}
        placeholder="Task name — try !high #bug @tomorrow"
        aria-label="New task name"
        className="h-9 w-full rounded-md border border-primary/50 bg-card px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        disabled={create.isPending}
      />
      {hasPreview ? (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 px-1 text-[11px]" aria-live="polite">
          {parsed.priority ? (
            <span className={cn('inline-flex items-center gap-1 rounded-full bg-muted px-1.5 py-0.5 font-medium', PRIORITY_META[parsed.priority].text)}>
              <span className={cn('size-1.5 rounded-full', PRIORITY_META[parsed.priority].dot)} aria-hidden />
              {PRIORITY_META[parsed.priority].label}
            </span>
          ) : null}
          {parsed.type ? (
            <span className={cn('inline-flex items-center rounded px-1.5 py-0.5 font-semibold', TYPE_META[parsed.type].className)}>{TYPE_META[parsed.type].label}</span>
          ) : null}
          {parsed.dueDate ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-1.5 py-0.5 font-medium text-muted-foreground">
              <CalendarIcon className="size-3" aria-hidden />
              {dueChip?.label ?? parsed.dueDate}
            </span>
          ) : null}
          <span className="truncate text-muted-foreground/70">{parsed.title ? `→ ${parsed.title}` : 'add a task name'}</span>
        </div>
      ) : null}
    </form>
  );
}
