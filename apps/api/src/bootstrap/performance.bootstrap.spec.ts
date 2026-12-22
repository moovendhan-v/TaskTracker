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
