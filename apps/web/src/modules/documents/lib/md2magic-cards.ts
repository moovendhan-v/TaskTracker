import { isClosedCategory, type TaskResponse } from '@taskflow/shared-types';
import { formatNumericDate } from '@/lib/periods';
import { TASK_LIST_LABELS, type TaskEmbed } from './task-embeds';

/** A task or a list of them, as Md2Magic shows it beside the text. It holds no people. */
export type Md2MagicCard = {
  id?: string;
  title: string;
  label?: string;
  status?: { name: string; color: string };
  note?: string;
  done?: boolean;
  off?: boolean;
  items?: Md2MagicCard[];
  total?: number;
};

/** What a card is called in the text and in the message. */
export const cardKey = (embed: TaskEmbed) => (embed.kind === 'task' ? `task-${embed.number}` : `tasks-${embed.preset}-${embed.limit}`);

export function taskCard({ id, number, title, status, dueDate }: Pick<TaskResponse, 'id' | 'number' | 'title' | 'status' | 'dueDate'>): Md2MagicCard {
  return {
    id,
    label: `#${number}`,
    title,
    status: { name: status.name, color: status.color },
    ...(dueDate && { note: formatNumericDate(dueDate) }),
    ...(isClosedCategory(status.category) && { done: true }),
  };
}

/** The same words for a task that is gone and for one that the reader may not see. */
export const unavailableCard = (number: number): Md2MagicCard => ({ label: `#${number}`, title: 'This task is not available to you.', off: true });

export function taskListCard({ preset, limit }: Extract<TaskEmbed, { kind: 'tasks' }>, tasks: TaskResponse[], total: number): Md2MagicCard {
  return { title: TASK_LIST_LABELS[preset], total, items: tasks.slice(0, limit).map(taskCard) };
}
