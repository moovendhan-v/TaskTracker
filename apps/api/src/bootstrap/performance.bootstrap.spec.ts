import { expect, it } from 'vitest';
import { requestSample } from './performance.bootstrap.js';

it('reports slow, aborted and server-error requests with bounded route labels', () => {
  expect(requestSample('/api/graphql', 200, 999, true)).toBeNull();
  expect(requestSample('/api/graphql', 200, 1000, true)?.route).toBe('graphql');
  expect(requestSample('/api/storage/private-link', 503, 12.3, true)).toEqual({
    event: 'http.request', route: 'storage', status: 503, durationMs: 12,
  });
  expect(requestSample('/api/private-link', 200, 10, false)).toMatchObject({ route: 'other', status: null });
});

it('groups routes into a fixed set and classes statuses', async () => {
  const { routeGroup, statusClass } = await import('./performance.bootstrap.js');
  expect(routeGroup('/api/graphql')).toBe('graphql');
  expect(routeGroup('/api/storage/abc123?sig=secret')).toBe('storage');
  expect(routeGroup('/api/anything-else/xyz')).toBe('other');
  expect(routeGroup('/not-api/graphql')).toBe('other');
  expect(statusClass(204, true)).toBe('2xx');
  expect(statusClass(503, true)).toBe('5xx');
  expect(statusClass(200, false)).toBe('aborted');
});

it('keeps a well-formed caller request id and replaces anything else', async () => {
  const { requestIdFrom } = await import('./performance.bootstrap.js');
  expect(requestIdFrom('edge-1234abcd')).toBe('edge-1234abcd');
  for (const bad of [undefined, 'short', 'has spaces in it', '<script>alert(1)</script>', 'x'.repeat(129), ['a', 'b']]) {
    expect(requestIdFrom(bad as never)).toMatch(/^[0-9a-f-]{36}$/);
  }
});
