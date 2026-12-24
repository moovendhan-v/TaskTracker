import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { isPending, optimisticAdd, optimisticPatch, optimisticRemove, optimisticReorder, pendingId } from './optimistic';

type Row = { id: string; title: string };
const key = ['rows'];
const setup = () => {
  const client = new QueryClient();
  client.setQueryData<Row[]>(key, [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }, { id: 'c', title: 'C' }]);
  return { client, rows: () => client.getQueryData<Row[]>(key)!.map((row) => `${row.id}:${row.title}`) };
};

describe('optimistic list changes', () => {
  it('marks new items as pending until the server gives them an id', () => {
    const id = pendingId();
    expect(isPending({ id })).toBe(true);
    expect(isPending({ id: 'a' })).toBe(false);
    expect(pendingId()).not.toBe(id);
  });

  it('adds at once and undoes only its own item', async () => {
    const { client, rows } = setup();
    const undoFirst = await optimisticAdd(client, key, { id: 'p1', title: 'New' });
    await optimisticAdd(client, key, { id: 'p2', title: 'Newer' });
    expect(rows()).toEqual(['a:A', 'b:B', 'c:C', 'p1:New', 'p2:Newer']);
    undoFirst();
    expect(rows()).toEqual(['a:A', 'b:B', 'c:C', 'p2:Newer']);
  });

  it('removes at once and puts the item back where it was', async () => {
    const { client, rows } = setup();
    const undo = await optimisticRemove<Row>(client, key, 'b');
    expect(rows()).toEqual(['a:A', 'c:C']);
    undo();
    expect(rows()).toEqual(['a:A', 'b:B', 'c:C']);
  });

  it('patches and restores one item', async () => {
    const { client, rows } = setup();
    const undo = await optimisticPatch<Row>(client, key, 'c', (row) => ({ ...row, title: 'Changed' }));
    expect(rows()).toEqual(['a:A', 'b:B', 'c:Changed']);
    undo();
    expect(rows()).toEqual(['a:A', 'b:B', 'c:C']);
  });

  it('reorders and restores the order, keeping items added meanwhile', async () => {
    const { client, rows } = setup();
    const undo = await optimisticReorder<Row>(client, key, (items) => [items[2]!, items[0]!, items[1]!]);
    expect(rows()).toEqual(['c:C', 'a:A', 'b:B']);
    await optimisticAdd(client, key, { id: 'p', title: 'P' });
    undo();
    expect(rows()).toEqual(['a:A', 'b:B', 'c:C', 'p:P']);
  });
});
