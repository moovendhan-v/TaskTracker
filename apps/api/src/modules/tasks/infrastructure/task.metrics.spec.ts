import { expect, it } from 'vitest';
import { metricsRegistry } from '../../../core/metrics/registry.js';
import { filterKind, timeTaskQuery } from './task.metrics.js';

it('labels reads by kind only, and still records a failed read', async () => {
  expect(filterKind({ search: 'design', filter: null })).toBe('text');
  expect(filterKind({ search: null, filter: { op: 'and' } as never })).toBe('filter');
  expect(filterKind({ search: null, filter: null })).toBe('none');

  await expect(timeTaskQuery({ query: 'search', scope: {}, page: 'deep', filter: 'none' }, () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
  const text = await metricsRegistry.getSingleMetricAsString('taskflow_task_query_duration_seconds');
  expect(text).toContain('query="search",page="deep",filter="none",scope="workspace"');
});
