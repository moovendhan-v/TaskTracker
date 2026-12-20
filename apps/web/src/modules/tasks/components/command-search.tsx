import { useNavigate } from '@tanstack/react-router';
import type { TaskStatusResponse } from '@taskflow/shared-types';
import { ArmchairIcon, FileTextIcon, FolderIcon, HashIcon, HomeIcon, InboxIcon, type LucideIcon, MessagesSquareIcon, SearchIcon, SquareKanbanIcon, UserIcon } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Modal } from '@/components/kit/modal';
import { StatusPill } from '@/components/kit/status-pill';
import { cn } from '@/lib/cn';
import { channelLabel, useChatChannels } from '@/modules/chat';
import { useDocumentTree } from '@/modules/documents';
import { useMembers } from '@/modules/members';
import { useTaskSearch } from '../hooks/use-tasks';

/** One thing you can jump to or do from the palette. */
interface Entry {
  key: string;
  group: string;
  label: string;
  sublabel?: string;
  icon: LucideIcon;
  status?: TaskStatusResponse;
  run: () => void;
}

const matches = (text: string, query: string) => text.toLowerCase().includes(query);

/**
 * The global command palette (Cmd/Ctrl+K): search tasks, docs, channels and people from anywhere
 * and jump to them, plus quick actions to reach any area. Each source is searched with the
 * caller's own access, so results never leak past what the server already allows.
 */
export function CommandSearch({ workspaceId, onOpen }: { workspaceId: string; onOpen: (taskId: string) => void }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen((value) => !value);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-8 w-full max-w-xl items-center gap-2 rounded-lg border bg-muted/50 px-3 text-sm text-muted-foreground hover:bg-muted"
      >
        <SearchIcon className="size-4" />
        <span className="flex-1 truncate text-left">Search or jump to…</span>
        <kbd className="rounded border bg-card px-1.5 font-mono text-[11px]">⌘K</kbd>
      </button>
      <Modal open={open} onOpenChange={setOpen} title="Command palette" hideTitle size="md">
        {open ? <Palette workspaceId={workspaceId} onOpen={onOpen} onClose={() => setOpen(false)} /> : null}
      </Modal>
    </>
  );
}

/** The palette's body. Mounted only while open, so its searches don't run on every page. */
function Palette({ workspaceId, onOpen, onClose }: { workspaceId: string; onOpen: (taskId: string) => void; onClose: () => void }) {
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const query = useDeferredValue(text.trim());
  const lower = query.toLowerCase();
  const hasQuery = query.length > 0;

  const go = (to: string, params?: Record<string, string>) => {
    onClose();
    void navigate({ to, params: { workspaceId, ...params } });
  };

  const actions = useMemo<Entry[]>(
    () => [
      { key: 'go-home', group: 'Go to', label: 'Home', icon: HomeIcon, run: () => go('/w/$workspaceId') },
      { key: 'go-my', group: 'Go to', label: 'My tasks', icon: SquareKanbanIcon, run: () => go('/w/$workspaceId/my') },
      { key: 'go-inbox', group: 'Go to', label: 'Inbox', icon: InboxIcon, run: () => go('/w/$workspaceId/inbox') },
      { key: 'go-docs', group: 'Go to', label: 'Docs', icon: FileTextIcon, run: () => go('/w/$workspaceId/docs') },
      { key: 'go-chat', group: 'Go to', label: 'Chat', icon: MessagesSquareIcon, run: () => go('/w/$workspaceId/chat') },
      { key: 'go-office', group: 'Go to', label: 'Office', icon: ArmchairIcon, run: () => go('/w/$workspaceId/office') },
      { key: 'go-people', group: 'Go to', label: 'People', icon: UserIcon, run: () => go('/w/$workspaceId/people') },
    ],
    // go() is stable enough for a palette; workspaceId is the only real dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [workspaceId],
  );

  // Tasks: the existing search (also returns the most recent when the box is empty, for a useful idle state).
  const taskResults = useTaskSearch(workspaceId, {}, { search: query.replace(/^#/, '') || null, sort: [{ field: 'updatedAt', direction: 'desc' }] }, true);
  const docTree = useDocumentTree(workspaceId, query);
  const channels = useChatChannels(workspaceId, true);
  const members = useMembers(workspaceId);

  const entries = useMemo<Entry[]>(() => {
    const list: Entry[] = [];

    const matchingActions = hasQuery ? actions.filter((action) => matches(action.label, lower)) : actions;
    list.push(...matchingActions);

    for (const task of (taskResults.data?.items ?? []).slice(0, 6)) {
      list.push({
        key: `task-${task.id}`,
        group: 'Tasks',
        label: task.title,
        sublabel: `#${task.number}`,
        icon: SquareKanbanIcon,
        status: task.status,
        run: () => {
          onClose();
          onOpen(task.id);
        },
      });
    }

    if (hasQuery) {
      for (const doc of (docTree.data ?? []).filter((node) => matches(node.title, lower)).slice(0, 5)) {
        list.push({
          key: `doc-${doc.id}`,
          group: 'Docs',
          label: doc.title || 'Untitled',
          sublabel: doc.kind === 'folder' ? 'Folder' : undefined,
          icon: doc.kind === 'folder' ? FolderIcon : FileTextIcon,
          run: () => go('/w/$workspaceId/docs/$documentId', { documentId: doc.id }),
        });
      }
      for (const channel of (channels.data ?? []).filter((item) => matches(channelLabel(item), lower)).slice(0, 5)) {
        list.push({
          key: `channel-${channel.id}`,
          group: 'Channels',
          label: channelLabel(channel),
          icon: channel.kind === 'dm' ? MessagesSquareIcon : HashIcon,
          run: () => go('/w/$workspaceId/chat/$channelId', { channelId: channel.id }),
        });
      }
      for (const member of (members.data ?? []).filter((item) => matches(item.name, lower)).slice(0, 5)) {
        list.push({
          key: `person-${member.userId}`,
          group: 'People',
          label: member.name,
          sublabel: member.roleName,
          icon: UserIcon,
          run: () => go('/w/$workspaceId/people'),
        });
      }
    }

    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasQuery, lower, actions, taskResults.data, docTree.data, channels.data, members.data]);

  // Clamp the highlight into range as results shrink (reset to the top happens on each keystroke).
  const activeIndex = Math.min(active, Math.max(0, entries.length - 1));

  // Group headers are drawn where the group changes as we walk the flat list.
  let lastGroup = '';

  return (
    <div>
      <div className="relative border-b">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          autoFocus
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setActive((index) => Math.min(entries.length - 1, index + 1));
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setActive((index) => Math.max(0, index - 1));
            } else if (event.key === 'Enter') {
              event.preventDefault();
              entries[activeIndex]?.run();
            }
          }}
          placeholder="Search tasks, docs, channels, people — or a page to open"
          aria-label="Search or jump to"
          role="combobox"
          aria-expanded
          aria-controls="command-results"
          className="h-12 w-full bg-transparent pr-4 pl-10 text-base outline-none"
        />
      </div>
      <ul id="command-results" role="listbox" aria-label="Results" className="max-h-96 overflow-y-auto p-2">
        {entries.map((entry, index) => {
          const header = entry.group !== lastGroup ? entry.group : null;
          lastGroup = entry.group;
          const Icon = entry.icon;
          return (
            <li key={entry.key} role="option" aria-selected={index === activeIndex}>
              {header ? <div className="px-3 pt-2 pb-1 font-mono text-[10.5px] font-semibold tracking-[0.06em] text-subtle-foreground uppercase">{header}</div> : null}
              <button
                type="button"
                onMouseMove={() => setActive(index)}
                onClick={() => entry.run()}
                className={cn('flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm', index === activeIndex && 'bg-muted')}
              >
                <Icon className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                {entry.status ? <StatusPill status={entry.status} /> : entry.sublabel ? <span className="shrink-0 text-xs text-muted-foreground">{entry.sublabel}</span> : null}
              </button>
            </li>
          );
        })}
        {hasQuery && entries.length === 0 ? <li className="p-6 text-center text-sm text-muted-foreground">Nothing matches “{query}”.</li> : null}
      </ul>
    </div>
  );
}
