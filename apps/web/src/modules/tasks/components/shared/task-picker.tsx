import { useQuery } from '@tanstack/react-query';
import { useId, useState, type KeyboardEvent } from 'react';
import type { TaskResponse } from '@taskflow/shared-types';
import { cn } from '@/lib/cn';
import { queryKeys } from '@/lib/query-keys';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { tasksApi } from '../../api/tasks.api';
import { StatusDot } from './status-picker';

const RESULTS = 8;

export type PickedTask = Pick<TaskResponse, 'id' | 'number' | 'title' | 'status'>;

interface TaskPickerProps {
  workspaceId: string;
  /** Tasks not to offer (the task itself, ones already linked). */
  excludeIds?: ReadonlySet<string>;
  onPick: (task: PickedTask) => void;
  /** A typed number with no matching title ("#42" or "42"): pick that task by number. */
  onPickNumber?: (number: number) => void;
  placeholder?: string;
  label: string;
  disabled?: boolean;
  className?: string;
}

/**
 * Find a task by its title (or its number) and pick it. A combobox: type to search the workspace,
 * arrows to move, Enter to pick, Escape to close.
 */
export function TaskPicker({ workspaceId, excludeIds, onPick, onPickNumber, placeholder = 'Search tasks by title or #number', label, disabled, className }: TaskPickerProps) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const term = useDebouncedValue(text.trim(), 200);
  const number = /^#?\d+$/.test(term) ? Number(term.replace('#', '')) : null;
  const enabled = open && (term.length >= 2 || number !== null);
  const search = useQuery({
    queryKey: queryKeys.taskSearch(workspaceId, { picker: term }),
    queryFn: () => tasksApi.search(workspaceId, {}, { search: number === null ? term : String(number), page: 1, pageSize: RESULTS }),
    enabled,
    staleTime: 30_000,
  });
  const options = (search.data?.items ?? []).filter((task) => !excludeIds?.has(task.id));
  const byNumber = number !== null && onPickNumber && !options.some((task) => task.number === number);
  const count = options.length + (byNumber ? 1 : 0);

  const reset = () => {
    setText('');
    setActive(0);
    setOpen(false);
  };
  const choose = (index: number) => {
    const task = options[index];
    if (task) onPick(task);
    else if (byNumber && number !== null && onPickNumber) onPickNumber(number);
    else return;
    reset();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      if (count) setActive((index) => (index + (event.key === 'ArrowDown' ? 1 : count - 1)) % count);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (count) choose(Math.min(active, count - 1));
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    }
  };

  return (
    <div className={cn('relative min-w-0 flex-1', className)}>
      <input
        role="combobox"
        aria-label={label}
        aria-expanded={open && enabled}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && count ? `${listId}-${Math.min(active, count - 1)}` : undefined}
        value={text}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(event) => {
          setText(event.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        className="h-8 w-full min-w-0 rounded-md bg-transparent px-1 text-sm outline-none placeholder:text-muted-foreground focus-visible:bg-muted/50"
      />
      {open && enabled ? (
        <ul id={listId} role="listbox" aria-label={label} className="absolute top-full right-0 left-0 z-50 mt-1 max-h-72 overflow-auto rounded-md border bg-popover p-1 text-sm shadow-popover">
          {options.map((task, index) => (
            <li
              key={task.id}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              // Pick on mouse down, before the input's blur closes the list.
              onMouseDown={(event) => {
                event.preventDefault();
                choose(index);
              }}
              onMouseEnter={() => setActive(index)}
              className={cn('flex cursor-pointer items-center gap-2 rounded px-2 py-1.5', index === active && 'bg-muted')}
            >
              <StatusDot status={task.status} />
              <span className="font-mono text-[11.5px] text-subtle-foreground">#{task.number}</span>
              <span className="min-w-0 flex-1 truncate">{task.title}</span>
            </li>
          ))}
          {byNumber ? (
            <li
              id={`${listId}-${options.length}`}
              role="option"
              aria-selected={active === options.length}
              onMouseDown={(event) => {
                event.preventDefault();
                choose(options.length);
              }}
              className={cn('cursor-pointer rounded px-2 py-1.5 text-muted-foreground', active === options.length && 'bg-muted')}
            >
              Task #{number}
            </li>
          ) : null}
          {!count ? <li className="px-2 py-1.5 text-muted-foreground">{search.isFetching || term !== text.trim() ? 'Searching…' : search.isError ? "Couldn't search tasks" : 'No matching tasks'}</li> : null}
        </ul>
      ) : null}
    </div>
  );
}
