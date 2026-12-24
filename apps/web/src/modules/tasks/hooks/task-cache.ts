import type { InfiniteData, QueryClient, QueryKey } from '@tanstack/react-query';
import type { Paginated, TaskResponse } from '@taskflow/shared-types';
import { queryKeys } from '@/lib/query-keys';

type TaskPage = Paginated<TaskResponse>;
type Cached = TaskPage | TaskResponse | TaskResponse[] | InfiniteData<TaskPage>;
type Patch = (task: TaskResponse) => TaskResponse;

// Activity, attachments, QA and other non-task records share the same invalidation root.
const collections = new Set(['list', 'search', 'sprint', 'backlog', 'subtasks']);

type Location = { page: number; index: number };

function taskAt(data: Cached, { page, index }: Location) {
  if (Array.isArray(data)) return data[index];
  if ('pages' in data) return data.pages[page]?.items[index];
  if ('items' in data) return data.items[index];
  return data;
}

function patchCached(data: Cached, id: string, patch: (task: TaskResponse, at: Location) => TaskResponse): Cached {
  function updateItems(items: TaskResponse[], page = 0) {
    const index = items.findIndex((task) => task.id === id);
    const task = items[index];
    if (!task) return items;
    const next = patch(task, { page, index });
    if (next === task) return items;
    const copy = items.slice();
    copy[index] = next;
    return copy;
  }

  function updatePage(page: TaskPage, index = 0) {
    const items = updateItems(page.items, index);
    return items === page.items ? page : { ...page, items };
  }

  if (Array.isArray(data)) return updateItems(data);
  if ('pages' in data) {
    let pages = data.pages;
    data.pages.forEach((page, index) => {
      const next = updatePage(page, index);
      if (next === page) return;
      if (pages === data.pages) pages = pages.slice();
      pages[index] = next;
    });
    return pages === data.pages ? data : { ...data, pages };
  }
  if ('items' in data) return updatePage(data);
  return data.id === id ? patch(data, { page: 0, index: 0 }) : data;
}

export async function optimisticallyUpdateTask(client: QueryClient, workspaceId: string, id: string, patch: Patch) {
  const root = queryKeys.tasksRoot(workspaceId);
  const filters = {
    queryKey: root,
    predicate: ({ queryKey }: { queryKey: QueryKey }) => {
      const kind = queryKey[root.length];
      return kind === 'detail' ? queryKey[root.length + 1] === id : typeof kind === 'string' && collections.has(kind);
    },
  };
  await client.cancelQueries(filters);
  const changes: { key: QueryKey; originals: Map<TaskResponse, TaskResponse> }[] = [];
  for (const [key, data] of client.getQueriesData<Cached>(filters)) {
    if (!data) continue;
    const matches: { before: TaskResponse; at: Location }[] = [];
    const next = patchCached(data, id, (before, at) => {
      matches.push({ before, at });
      return patch(before);
    });
    if (next === data) continue;

    // Structural sharing can change identity. Record the stored rows without rescanning pages.
    const saved = client.setQueryData<Cached>(key, next);
    if (!saved || saved === data) continue;
    const originals = new Map<TaskResponse, TaskResponse>();
    for (const { before, at } of matches) {
      const after = taskAt(saved, at);
      if (after && after !== before) originals.set(after, before);
    }
    changes.push({ key, originals });
  }

  return () => {
    for (const { key, originals } of changes) {
      client.setQueryData<Cached>(key, (current) => {
        if (!current) return undefined;
        const restored = patchCached(current, id, (task) => originals.get(task) ?? task);
        // Skip the write if another edit or refetch replaced this task.
        return restored === current ? undefined : restored;
      });
    }
  };
}

/**
 * A copy of the task from any list, board, search or sprint already in the cache, so its panel can
 * show at once while the full task loads. Undefined when no view has it.
 */
export function findCachedTask(client: QueryClient, workspaceId: string, id: string): TaskResponse | undefined {
  const root = queryKeys.tasksRoot(workspaceId);
  for (const [key, data] of client.getQueriesData<Cached>({ queryKey: root })) {
    const kind = key[root.length];
    if (!data || typeof kind !== 'string' || !collections.has(kind)) continue;
    const items = Array.isArray(data) ? data : 'pages' in data ? data.pages.flatMap((page) => page.items) : 'items' in data ? data.items : [data];
    const found = items.find((task) => task.id === id);
    if (found) return found;
  }
  return undefined;
}
