# Runtime scaling checks

## Automation scheduling

A tick processes up to 200 eligible workspaces. Each API process remembers the last workspace in a full batch. The next query starts after that UUID and wraps around. Restarts reset the cursor. Postgres advisory locks, leases and fire keys still coordinate concurrent workers. Keep the existing `AUTOMATION_TICK_SECONDS` setting. Zero disables the scheduler.

Look for `automation.sweep` warnings when a batch is full, a sweep fails or a tick takes at least one interval. Compare `durationMs` with the configured interval. `scanned` counts workspaces returned, including ones locked by another process. `failures` counts failed workspace sweeps or a failed discovery query. A full batch signals capacity pressure and can include recurring rules with no jobs due.

## HTTP performance

Search API warnings for `http.request`. The API records responses taking at least 1,000 ms, HTTP 5xx responses and interrupted connections. A null status means the response did not finish. Route labels use a fixed allowlist. Requests include no body, query text or user identifiers in these logs. GraphQL application errors returned with HTTP 200 only appear here if slow. These samples cannot be used to calculate overall latency percentiles.

## Redis

Use the same Redis 7 instance for all replicas via `REDIS_URL`. Cache misses take an extra Redis round trip to snapshot tag versions. Invalidation removes versions atomically with cached entries. An overlapping read still returns its result to its caller, but a version mismatch prevents it from filling the cache. During a rolling upgrade, older replicas do not participate in this protection. Complete the rollout to all replicas before relying on it.

Run the two-client integration test with a disposable Redis instance. Without `TEST_REDIS_URL` this test is skipped.

```sh
TEST_REDIS_URL=redis://127.0.0.1:6379 pnpm --filter @taskflow/api exec vitest run src/core/cache/redis.cache-store.spec.ts
```

## Large task lists

Groups above 40 tasks render in chunks of 20 near the viewport. Focus and drag keep a chunk mounted. Browsers without IntersectionObserver render every row. Selection and export still use all loaded tasks. Browser find only sees mounted rows, so use task search for offscreen results. Check keyboard navigation with J and K and drag a task while scrolling across group boundaries.
