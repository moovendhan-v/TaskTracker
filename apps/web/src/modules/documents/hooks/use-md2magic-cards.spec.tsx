import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DocTasksProvider } from '../components/task-embeds';
import { useMd2MagicCards } from './use-md2magic-cards';

const tasks = vi.hoisted(() => ({
  open: vi.fn(),
  searched: [] as boolean[],
  make: (number: number, category = 'active') => ({ id: `id-${number}`, number, title: `Task ${number}`, dueDate: null, assigneeIds: ['a-person'], description: 'Secret plans', status: { name: 'Open', color: '#2563eb', category } }),
}));
vi.mock('@/modules/tasks', () => ({
  tasksApi: { byNumber: (_: string, number: number) => (number < 100 ? Promise.resolve(tasks.make(number, number === 2 ? 'done' : 'active')) : Promise.reject(new Error('Not found'))) },
  useOpenTask: () => tasks.open,
  useTaskSearch: (_: string, __: object, ___: object, enabled: boolean) => {
    tasks.searched.push(enabled);
    return { data: enabled ? { items: [tasks.make(3), tasks.make(4)], total: 9 } : undefined };
  },
}));

const inWorkspace = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>
    <DocTasksProvider workspaceId="w">{children}</DocTasksProvider>
  </QueryClientProvider>
);
const single = (number: number) => ({ kind: 'task', number }) as const;

describe('useMd2MagicCards', () => {
  afterEach(cleanup);

  it('hands over what a card shows, and no people or descriptions', async () => {
    const embeds = [single(1), single(100), { kind: 'tasks', preset: 'mine', limit: 1 } as const];
    const { result } = renderHook(() => useMd2MagicCards(embeds, [2, 200]), { wrapper: inWorkspace });
    await waitFor(() => expect(Object.keys(result.current.cards)).toHaveLength(4));
    const status = { name: 'Open', color: '#2563eb' };
    expect(result.current.cards).toEqual({
      'task-1': { id: 'id-1', label: '#1', title: 'Task 1', status },
      'task-2': { id: 'id-2', label: '#2', title: 'Task 2', status, done: true },
      // In a sentence, `#200` may be no task at all.
      'task-100': { label: '#100', title: 'This task is not available to you.', off: true },
      'tasks-mine-1': { title: 'My open tasks', total: 9, items: [{ id: 'id-3', label: '#3', title: 'Task 3', status }] },
    });
    // Of the four lists, only the one in the page is looked up.
    expect(tasks.searched.slice(0, 4).filter(Boolean)).toHaveLength(1);

    result.current.open('id-4');
    result.current.open({});
    expect(tasks.open).not.toHaveBeenCalled();
    result.current.open('id-3');
    expect(tasks.open).toHaveBeenCalledExactlyOnceWith('id-3');
  });
});
