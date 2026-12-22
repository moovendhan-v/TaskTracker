import { Histogram } from 'prom-client';
import { LATENCY_BUCKETS, metricsRegistry } from '../../../core/metrics/registry.js';
import type { NormalizedQuery } from '../../../core/query/normalize-query.js';
import type { TaskSearchScope } from '../domain/task.repository.js';

const taskQueries = new Histogram({
  name: 'taskflow_task_query_duration_seconds',
  help: 'Database time for task list reads (cache misses only), by query, scope and page.',
  labelNames: ['query', 'scope', 'page', 'filter'] as const,
  buckets: LATENCY_BUCKETS,
  registers: [metricsRegistry],
});

export interface TaskQueryLabels {
  query: 'search' | 'window';
  scope: TaskSearchScope;
  /** First page, a later offset page, or a cursor continuation. */
  page: 'first' | 'deep' | 'next';
  /** Text search, structured filter, or neither. */
  filter: 'text' | 'filter' | 'none';
}

export function filterKind(query: Pick<NormalizedQuery, 'search' | 'filter'>): TaskQueryLabels['filter'] {
  return query.search ? 'text' : query.filter ? 'filter' : 'none';
}

/** Times one task list read. Labels say what kind of read it was, never whose. */
export async function timeTaskQuery<T>({ query, scope, page, filter }: TaskQueryLabels, read: () => Promise<T>): Promise<T> {
  const stop = taskQueries.startTimer({
    query, page, filter,
    scope: scope.listId ? 'list' : scope.spaceId ? 'space' : 'workspace',
  });
  try {
    return await read();
  } finally {
    stop();
  }
}
