import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { Registry } from 'prom-client';

/**
 * The one Prometheus registry. Modules declare their own instruments next to the
 * code they measure and register them here. Recording is an in-memory update, so
 * instruments cost almost nothing when METRICS_PORT is off and nothing is scraped.
 *
 * Label values must come from small fixed sets (route groups, schema field names,
 * outcomes). Never ids, emails, titles, SQL, variables or anything a caller types.
 */
export const metricsRegistry = new Registry();

/**
 * Seconds, from 1 ms to a minute. Shared so latency panels can compare histograms. Under overload,
 * requests wait well past the 10 s statement timeout; a lower top bucket would cap every percentile.
 */
export const LATENCY_BUCKETS = [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60];

/** Per-request counters shared by the HTTP middleware, the GraphQL plugin and the TypeORM subscriber. */
export interface RequestTelemetry {
  readonly requestId: string;
  dbQueries: number;
}

const telemetry = new AsyncLocalStorage<RequestTelemetry>();

export function runWithTelemetry<T>(store: RequestTelemetry, work: () => T): T {
  return telemetry.run(store, work);
}

export function currentTelemetry(): RequestTelemetry | undefined {
  return telemetry.getStore();
}

/** `value` if it is one of `allowed`, else `fallback`, so a label can never take an unexpected value. */
export function boundedLabel<T extends string>(value: string | undefined, allowed: ReadonlySet<string>, fallback: T): string {
  return value !== undefined && allowed.has(value) ? value : fallback;
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

/** Whether a scrape may read metrics: constant time, and hashed first so the token's length isn't observable either. */
export function metricsAuthorized(request: Pick<IncomingMessage, 'headers'>, token: string | undefined): boolean {
  if (token === undefined) return true;
  const header = request.headers.authorization ?? '';
  return header.startsWith('Bearer ') && timingSafeEqual(digest(header.slice(7)), digest(token));
}
