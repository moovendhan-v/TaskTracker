import { Counter } from 'prom-client';
import { metricsRegistry } from '../metrics/registry.js';

/** hit/miss for a cacheable read; bypass when the call can't use the cache (inside a write transaction, no scope). */
export const cacheLookups = new Counter({
  name: 'taskflow_cache_lookups_total',
  help: 'Cached reads by scope and result.',
  labelNames: ['scope', 'result'] as const,
  registers: [metricsRegistry],
});

/** stored, or skipped because an invalidation overlapped the read (the result could be stale). */
export const cacheFills = new Counter({
  name: 'taskflow_cache_fills_total',
  help: 'Cache misses read from the database, by whether the result was stored.',
  labelNames: ['result'] as const,
  registers: [metricsRegistry],
});

export const cacheInvalidatedTags = new Counter({
  name: 'taskflow_cache_invalidated_tags_total',
  help: 'Cache tags invalidated after a change.',
  registers: [metricsRegistry],
});

/** Adapter failures, each treated as a miss (read, snapshot, write) or left to expire (invalidate). */
export const cacheErrors = new Counter({
  name: 'taskflow_cache_errors_total',
  help: 'Shared cache operations that failed.',
  labelNames: ['operation'] as const,
  registers: [metricsRegistry],
});
