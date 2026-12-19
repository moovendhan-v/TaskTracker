import { useState, type ReactNode } from 'react';
import { CalendarDaysIcon, InboxIcon } from 'lucide-react';
import { toast } from '@/components/ui/sonner';
import { cn } from '@/lib/cn';
import { getErrorMessage } from '@/lib/errors';
import { useSprints } from '@/modules/sprints';
import { TASK_DRAG_TYPE, tasksApi, useRefreshTaskLocation } from '@/modules/tasks';

interface Props {
  workspaceId: string;
  spaceId: string;
  listId?: string;
  sprintId?: string | null;
  label: string;
  enabled: boolean;
  className: string;
  children: ReactNode;
  onHover?: () => void;
}

export function TaskDropRow({ workspaceId, spaceId, listId, sprintId, label, enabled, className, children, onHover }: Props) {
  const [over, setOver] = useState(false);
  const refresh = useRefreshTaskLocation(workspaceId);

  async function move(id: string) {
    try {
      const task = await tasksApi.get(workspaceId, id);
      const sameSpace = task.spaceId === spaceId;
      const list = listId ?? (sameSpace ? task.listId : null);
      const sprint = sprintId !== undefined ? sprintId : sameSpace ? task.sprintId : null;
      if (sameSpace && list === task.listId && sprint === task.sprintId) return;
      await tasksApi.relocate(workspaceId, id, task.listId, spaceId, list, sprint);
      toast.success(`Moved to ${label}`);
      await refresh();
    } catch (error) {
      toast.error(getErrorMessage(error));
    }
  }

  return (
    <div
      data-space-drop={!listId && sprintId === undefined ? spaceId : undefined}
      data-list-drop={listId}
      data-sprint-drop={sprintId === null ? 'backlog' : sprintId}
      className={cn(className, over && 'bg-sidebar-accent ring-2 ring-inset ring-primary')}
      onDragOver={(event) => {
        if (!enabled || !event.dataTransfer.types.includes(TASK_DRAG_TYPE)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        setOver(true);
        onHover?.();
      }}
      onDragLeave={(event) => {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setOver(false);
      }}
      onDrop={(event) => {
        setOver(false);
        const id = event.dataTransfer.getData(TASK_DRAG_TYPE);
        if (!enabled || !id) return;
        event.preventDefault();
        void move(id);
      }}
    >
      {children}
    </div>
  );
}

export function SprintDropRows({ workspaceId, spaceId }: Pick<Props, 'workspaceId' | 'spaceId'>) {
  const { data: sprints = [] } = useSprints(workspaceId, spaceId);
  const targets = [{ id: null, name: 'Backlog' }, ...sprints.filter((sprint) => sprint.status !== 'completed')];
  return (
    <>
      <p className="mt-1 px-1.5 text-[10px] font-semibold tracking-wider text-sidebar-muted uppercase">Drop into sprint</p>
      {targets.map(({ id, name }) => (
        <TaskDropRow key={id ?? 'backlog'} workspaceId={workspaceId} spaceId={spaceId} sprintId={id} label={name} enabled
          className="flex items-center gap-2 rounded-md px-2 py-1 text-sm">
          {id ? <CalendarDaysIcon className="size-4" /> : <InboxIcon className="size-4" />}
          <span className="truncate">{name}</span>
        </TaskDropRow>
      ))}
    </>
  );
}
