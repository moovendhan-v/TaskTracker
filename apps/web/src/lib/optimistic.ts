import type { QueryClient, QueryKey } from '@tanstack/react-query';

/**
 * Optimistic changes to a cached list (React Query): the change shows at once, and the returned
 * function undoes exactly that change if the server refuses. Each undo touches only its own item, so
 * several quick changes in a row don't undo each other. Callers refetch the list when the request
 * settles, so the server's version replaces the guess.
 *
 * A new item gets a `pending:` id until the server answers; `isPending` lets the UI show it as
 * "Saving…" and keep actions that need a real id (edit, remove) off it.
 */
const PENDING = 'pending:';
let sequence = 0;

export function pendingId(): string {
  sequence += 1;
  return `${PENDING}${Date.now()}-${sequence}`;
}

export function isPending(item: { id: string }): boolean {
  return item.id.startsWith(PENDING);
}

type Undo = () => void;
type Item = { id: string };

async function settle(client: QueryClient, key: QueryKey) {
  // A refetch in flight would overwrite the optimistic list with the old one.
  await client.cancelQueries({ queryKey: key, exact: true });
}

/** Adds `item` to the end of the list (or where `place` puts it). Undo removes it. */
export async function optimisticAdd<T extends Item>(client: QueryClient, key: QueryKey, item: T, place?: (items: T[], item: T) => T[]): Promise<Undo> {
  await settle(client, key);
  client.setQueryData<T[]>(key, (items = []) => (place ? place(items, item) : [...items, item]));
  return () => client.setQueryData<T[]>(key, (items) => items?.filter((other) => other.id !== item.id));
}

/** Removes the item. Undo puts it back where it was (if it isn't back already). */
export async function optimisticRemove<T extends Item>(client: QueryClient, key: QueryKey, id: string): Promise<Undo> {
  await settle(client, key);
  const items = client.getQueryData<T[]>(key) ?? [];
  const index = items.findIndex((item) => item.id === id);
  const removed = items[index];
  client.setQueryData<T[]>(key, items.filter((item) => item.id !== id));
  return () => {
    if (!removed) return;
    client.setQueryData<T[]>(key, (current = []) => {
      if (current.some((item) => item.id === id)) return current;
      const copy = current.slice();
      copy.splice(Math.min(index, copy.length), 0, removed);
      return copy;
    });
  };
}

/** Changes one item. Undo restores what it was. */
export async function optimisticPatch<T extends Item>(client: QueryClient, key: QueryKey, id: string, patch: (item: T) => T): Promise<Undo> {
  await settle(client, key);
  const before = client.getQueryData<T[]>(key)?.find((item) => item.id === id);
  client.setQueryData<T[]>(key, (items) => items?.map((item) => (item.id === id ? patch(item) : item)));
  return () => {
    if (before) client.setQueryData<T[]>(key, (items) => items?.map((item) => (item.id === id ? before : item)));
  };
}

/** Replaces the whole list order (a move). Undo restores the previous order. */
export async function optimisticReorder<T extends Item>(client: QueryClient, key: QueryKey, reorder: (items: T[]) => T[]): Promise<Undo> {
  await settle(client, key);
  const before = client.getQueryData<T[]>(key);
  client.setQueryData<T[]>(key, (items = []) => reorder(items));
  return () => {
    if (!before) return;
    // Keep items added or removed meanwhile; only the order goes back.
    client.setQueryData<T[]>(key, (items = []) => {
      const order = new Map(before.map((item, index) => [item.id, index]));
      return items.slice().sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity));
    });
  };
}
