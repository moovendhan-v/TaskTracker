import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { PAGE_SIZE_MAX } from '@taskflow/shared-types';
import { useTaskSearch } from './use-tasks';

const { search, next } = vi.hoisted(() => ({ search: vi.fn(), next: vi.fn() }));
vi.mock('../api/tasks.api', () => ({ tasksApi: { search, window: next } }));

it('counts once and continues with the last position and ID, including zero positions', async () => {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const items = Array.from({ length: PAGE_SIZE_MAX }, (_, i) => ({ id: String(i), position: 0 }));
  search.mockResolvedValue({ items, page: 1, pageSize: PAGE_SIZE_MAX, total: PAGE_SIZE_MAX + 1 });
  next.mockResolvedValue({ items: [{ id: 'last', position: 1 }], hasMore: false });
  const { result, unmount } = renderHook(() => useTaskSearch('w', { listId: 'l', spaceId: 's' }, { search: 'test' }), { wrapper });
  await waitFor(() => expect(result.current.hasNextPage).toBe(true));
  await act(async () => { await result.current.fetchNextPage(); });
  await waitFor(() => expect(result.current.hasNextPage).toBe(false));
  expect(search).toHaveBeenCalledTimes(1);
  expect(next).toHaveBeenCalledWith('w', 'l', 's', { search: 'test', pageSize: PAGE_SIZE_MAX },
    expect.objectContaining({ position: 0, id: String(PAGE_SIZE_MAX - 1) }));
  expect(result.current.data?.items).toHaveLength(PAGE_SIZE_MAX + 1);
  expect(result.current.data?.total).toBe(PAGE_SIZE_MAX + 1);
  unmount();
  client.clear();
});
