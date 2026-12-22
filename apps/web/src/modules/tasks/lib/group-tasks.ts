import { TASK_PRIORITIES, type TaskPriority, type TaskResponse, type TaskStatusResponse } from '@taskflow/shared-types';

export const GROUP_BY = ['status', 'assignee', 'priority', 'none'] as const;
export type GroupBy = (typeof GROUP_BY)[number];

export interface TaskGroup {
  key: string;
  label: string;
  /** Status groups carry their status, so quick-add can create tasks in it. */
  status?: TaskStatusResponse;
  priority?: TaskPriority;
  assigneeId?: string | null;
  tasks: TaskResponse[];
}

const byPosition = (a: TaskResponse, b: TaskResponse) => a.position - b.position;

/** Each bucket owns its array, so sorting it never mutates query results. */
export function partitionTasks<K extends 'statusId' | 'type' | 'priority'>(tasks: readonly TaskResponse[], field: K) {
  const buckets = new Map<TaskResponse[K], TaskResponse[]>();
  for (const task of tasks) {
    const key = task[field];
    const bucket = buckets.get(key);
    if (bucket) bucket.push(task);
    else buckets.set(key, [task]);
  }
  return buckets;
}

export function tasksByStatus(tasks: readonly TaskResponse[]) {
  const columns = partitionTasks(tasks, 'statusId');
  for (const column of columns.values()) column.sort(byPosition);
  return columns;
}

/**
 * Splits tasks into the groups a list view shows. Status groups follow the
 * space's workflow and always appear (so each has its "Add task" row); other
 * groupings show only groups that have tasks.
 */
export function groupTasks(
  tasks: readonly TaskResponse[],
  by: GroupBy,
  statuses: readonly TaskStatusResponse[],
  memberName: (userId: string | null) => string | null,
): TaskGroup[] {
  if (by === 'none') return [{ key: 'all', label: 'All tasks', tasks: [...tasks].sort(byPosition) }];
  if (by === 'status') {
    const columns = tasksByStatus(tasks);
    return statuses.map((status) => ({ key: status.id, label: status.name, status, tasks: columns.get(status.id) ?? [] }));
  }
  if (by === 'priority') {
    const buckets = partitionTasks(tasks, 'priority');
    return TASK_PRIORITIES.flatMap((priority) => {
      const items = buckets.get(priority);
      if (!items) return [];
      const label = priority === 'none' ? 'No priority' : priority[0]!.toUpperCase() + priority.slice(1);
      return [{ key: priority, label, priority, tasks: items.sort(byPosition) }];
    });
  }
  const groups = new Map<string, TaskGroup>();
  for (const task of tasks) {
    const key = task.assigneeId ?? 'unassigned';
    const group = groups.get(key) ?? { key, label: task.assigneeId ? (memberName(task.assigneeId) ?? 'Former member') : 'Unassigned', assigneeId: task.assigneeId, tasks: [] };
    group.tasks.push(task);
    groups.set(key, group);
  }
  return [...groups.values()].map((group) => ({ ...group, tasks: group.tasks.sort(byPosition) })).sort((a, b) => (a.key === 'unassigned' ? 1 : b.key === 'unassigned' ? -1 : a.label.localeCompare(b.label)));
}
