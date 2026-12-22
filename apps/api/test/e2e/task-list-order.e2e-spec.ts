import { expect, it } from 'vitest';
import { createWorkspace } from './support/fixtures.js';

it('retains filtered totals and manual order on later and out-of-range task pages', async () => {
  const ws = await createWorkspace();
  const scope = { w: ws.workspaceId, l: ws.listId };
  for (const title of ['Alpha one', 'Beta', 'Alpha two', 'Alpha three']) {
    await ws.owner.data(
      'mutation($w: ID!, $l: ID!, $title: String!) { createTask(workspaceId: $w, listId: $l, input: { title: $title }) { id } }',
      { ...scope, title },
    );
  }
  const page = async (number: number) => {
    const result = await ws.owner.data<{ searchTasks: { total: number; items: { title: string }[] } }>(
      'query($w: ID!, $l: ID!, $q: ResourceQueryInput!) { searchTasks(workspaceId: $w, listId: $l, query: $q) { total items { title } } }',
      { ...scope, q: { search: 'Alpha', pageSize: 2, page: number } },
    );
    return result.searchTasks;
  };
  expect(await page(1)).toEqual({ total: 3, items: [{ title: 'Alpha one' }, { title: 'Alpha two' }] });
  expect(await page(2)).toEqual({ total: 3, items: [{ title: 'Alpha three' }] });
  expect(await page(3)).toEqual({ total: 3, items: [] });
});

it('continues a filtered list through position ties even after the boundary task is deleted', async () => {
  const ws = await createWorkspace();
  const scope = { w: ws.workspaceId, l: ws.listId };
  const ids: string[] = [];
  for (const title of ['Match one', 'Skip', 'Match two', 'Match three']) {
    const { createTask } = await ws.owner.data<{ createTask: { id: string } }>(
      'mutation($w: ID!, $l: ID!, $title: String!) { createTask(workspaceId: $w, listId: $l, input: { title: $title }) { id } }',
      { ...scope, title },
    );
    await ws.owner.data(
      'mutation($w: ID!, $t: ID!) { updateTask(workspaceId: $w, taskId: $t, input: { position: 0 }) { id } }',
      { w: ws.workspaceId, t: createTask.id },
    );
    if (title.startsWith('Match')) ids.push(createTask.id);
  }
  ids.sort();
  const query = `query($w: ID!, $l: ID!, $s: ID, $after: ID, $pos: Float, $q: ResourceQueryInput) {
    taskWindow(workspaceId: $w, listId: $l, spaceId: $s, afterId: $after, afterPosition: $pos, query: $q) {
      hasMore items { id }
    }
  }`;
  const vars = { ...scope, s: ws.spaceId, q: { search: 'Match', pageSize: 2 } };
  expect(await ws.owner.data(query, vars)).toEqual({ taskWindow: { hasMore: true, items: [{ id: ids[0] }, { id: ids[1] }] } });
  await ws.owner.data('mutation($w: ID!, $t: ID!) { deleteTask(workspaceId: $w, taskId: $t) }', { w: ws.workspaceId, t: ids[1] });
  expect(await ws.owner.data(query, { ...vars, after: ids[1], pos: 0 })).toEqual({ taskWindow: { hasMore: false, items: [{ id: ids[2] }] } });
  expect(await ws.owner.data(query, { ...vars, after: ids[2], pos: 0 })).toEqual({ taskWindow: { hasMore: false, items: [] } });
  await ws.owner.error(query, { ...vars, s: ws.workspaceId });
  await ws.owner.error(query, { ...vars, after: ids[0] });
  await ws.owner.error(query, { ...vars, pos: 0 });
  await ws.owner.error(query, { ...vars, q: { page: 2 } });
  await ws.owner.error(query, { ...vars, q: { sort: [{ field: 'number', direction: 'asc' }] } });
});
