import { useQueries } from '@tanstack/react-query';
import { useState } from 'react';
import { useOpenTask, useTaskSearch } from '@/modules/tasks';
import { useDocWorkspace } from '../components/task-embeds';
import { cardKey, taskCard, taskListCard, unavailableCard, type Md2MagicCard } from '../lib/md2magic-cards';
import { localToday, taskListQuery, type TaskEmbed, type TaskListPreset } from '../lib/task-embeds';
import { taskByNumberQuery } from './use-task-by-number';

/**
 * The tasks that a page names, looked up with the reader's own access, and always current.
 * `open` opens one of them, and nothing that wasn't handed over.
 */
export function useMd2MagicCards(embeds: TaskEmbed[], mentions: number[]) {
  const workspaceId = useDocWorkspace() ?? '';
  const [today] = useState(localToday);
  const openTask = useOpenTask();
  const single = new Set(embeds.flatMap((embed) => (embed.kind === 'task' ? [embed.number] : [])));
  const numbers = [...new Set([...single, ...mentions])];
  const tasks = useQueries({ queries: workspaceId ? numbers.map((number) => taskByNumberQuery(workspaceId, number)) : [] });

  const wants = (preset: TaskListPreset) => workspaceId !== '' && embeds.some((embed) => embed.kind === 'tasks' && embed.preset === preset);
  const lists = {
    open: useTaskSearch(workspaceId, {}, taskListQuery('open', today), wants('open')),
    mine: useTaskSearch(workspaceId, {}, taskListQuery('mine', today), wants('mine')),
    overdue: useTaskSearch(workspaceId, {}, taskListQuery('overdue', today), wants('overdue')),
    'due-soon': useTaskSearch(workspaceId, {}, taskListQuery('due-soon', today), wants('due-soon')),
  };

  const cards: Record<string, Md2MagicCard> = {};
  tasks.forEach((task, index) => {
    const number = numbers[index]!;
    if (task.data) cards[cardKey({ kind: 'task', number })] = taskCard(task.data);
    // `#12` in a sentence can be anything, so only a block says that there is no such task.
    else if (task.isError && single.has(number)) cards[cardKey({ kind: 'task', number })] = unavailableCard(number);
  });
  for (const embed of embeds) {
    if (embed.kind !== 'tasks') continue;
    const { data } = lists[embed.preset];
    if (data) cards[cardKey(embed)] = taskListCard(embed, data.items, data.total);
  }

  const ids = new Set(Object.values(cards).flatMap((card) => [card.id, ...(card.items ?? []).map((item) => item.id)]));
  const open = (id: unknown) => {
    if (typeof id === 'string' && ids.has(id)) openTask(id);
  };
  return { cards, open };
}
