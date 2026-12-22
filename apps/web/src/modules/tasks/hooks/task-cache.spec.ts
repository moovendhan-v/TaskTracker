import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { queryKeys } from '@/lib/query-keys';
import { optimisticallyUpdateTask } from './task-cache';

const a = { id: 'a', title: 'One' };
const b = { id: 'b', title: 'Two' };
const rename = (client: QueryClient, id: string, title: string) =>
  optimisticallyUpdateTask(client, 'w', id, (task) => ({ ...task, title }));

describe('optimistic task edits', () => {
  it('updates only task queries containing the target and preserves untouched pages', async () => {
    const client = new QueryClient();
    const key = queryKeys.taskSearch('w', {});
    const pages = [{ items: [b] }, { items: [a] }];
    const search = { pages, pageParams: [1, 2] };
    client.setQueryData(key, search);
    const unrelated = [queryKeys.taskActivity('w', 'a'), queryKeys.subtasks('w', 'b'), queryKeys.backlog('other', 's')];
    client.setQueryData(queryKeys.taskActivity('w', 'a'), [a]);
    client.setQueryData(queryKeys.subtasks('w', 'b'), [b]);
    client.setQueryData(queryKeys.backlog('other', 's'), [a]);
    const states = unrelated.map((other) => client.getQueryState(other));
    const rollback = await rename(client, 'a', 'Edited');
    const next = client.getQueryData<typeof search>(key);
    expect(next?.pages[0]).toBe(pages[0]);
    expect(next?.pages[1]?.items[0]?.title).toBe('Edited');
    rollback();
    expect(client.getQueryData(key)).toEqual(search);
    unrelated.forEach((other, index) => expect(client.getQueryState(other)).toBe(states[index]));
  });

  it('restores each copy separately when pagination shifts', async () => {
    const client = new QueryClient();
    const key = queryKeys.taskSearch('w', {});
    const search = { pages: [{ items: [a] }, { items: [{ ...a, title: 'Older' }] }], pageParams: [1, 2] };
    client.setQueryData(key, search);
    const rollback = await rename(client, 'a', 'First');
    expect(client.getQueryData<typeof search>(key)?.pages.map((page) => page.items[0]?.title)).toEqual(['First', 'First']);
    rollback();
    expect(client.getQueryData(key)).toEqual(search);
  });

  it('keeps independent edits in the same list when one fails', async () => {
    const client = new QueryClient();
    const key = queryKeys.tasks('w', 'l');
    client.setQueryData(key, { items: [a, b], total: 2 });
    const rollback = await rename(client, 'a', 'First');
    await rename(client, 'b', 'Second');
    rollback();
    expect(client.getQueryData(key)).toEqual({ items: [a, { ...b, title: 'Second' }], total: 2 });
  });

  it('leaves newer versions alone and never recreates an evicted query', async () => {
    const client = new QueryClient();
    const detail = queryKeys.task('w', 'a');
    const sprint = queryKeys.sprintTasks('w', 's');
    client.setQueryData(detail, a);
    client.setQueryData(sprint, [a]);
    const rollback = await rename(client, 'a', 'First');
    expect(client.getQueryData(sprint)).toEqual([{ ...a, title: 'First' }]);
    client.removeQueries({ queryKey: sprint });
    await rename(client, 'a', 'Second');
    rollback();
    expect(client.getQueryData(detail)).toEqual({ ...a, title: 'Second' });
    expect(client.getQueryData(sprint)).toBeUndefined();
  });
});
