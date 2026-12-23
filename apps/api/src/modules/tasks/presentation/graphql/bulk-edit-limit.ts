/**
 * How many bulk edits (`updateTasks`, up to 100 tasks each) one user may send a minute. A bulk edit
 * does the work of many single edits, so it has its own, lower limit than the per-request default:
 * a sixth of RATE_LIMIT_PER_MINUTE, at least 20 (20 a minute by default, so at most 2,000 tasks).
 * TasksModule sets it from the validated config at startup; the resolver's @Throttle reads it.
 */
let perMinute = 20;

export function setBulkEditsPerMinute(rateLimitPerMinute: number): void {
  perMinute = Math.max(20, Math.floor(rateLimitPerMinute / 6));
}

export function bulkEditsPerMinute(): number {
  return perMinute;
}
