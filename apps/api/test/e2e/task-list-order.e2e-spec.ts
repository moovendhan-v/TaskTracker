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
