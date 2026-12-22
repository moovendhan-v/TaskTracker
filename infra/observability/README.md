# TaskFlow API observability

## Collect metrics

Set `METRICS_PORT=9464` for the API and restart it. The listener binds only to `127.0.0.1`. The default value of zero disables collection and the listener. The port must be free and different from the public API port.

Run Prometheus in the same network namespace as the API, for example as a sidecar sharing the pod network. Use the supplied `prometheus.yml` or copy its scrape job into an existing configuration. The endpoint has no authentication. Keep it off public proxies. A container on a separate bridge network cannot reach this loopback address.

1. Check `curl -fsS http://127.0.0.1:9464/metrics` and confirm the target is up in Prometheus.
2. Add Prometheus as a Grafana data source. Import `grafana.json` and select that source.
3. Send a few task reads and wait for at least two scrapes. The dashboard expects the job name `taskflow`. Error series appear after the first error.

The eight panels show GraphQL request rate, p95 latency, errors per second, TypeORM query p95, database query rate, Node event loop lag, pool connections and pool waiters. GraphQL errors count even when HTTP returns 200. Labels exclude query strings, SQL, operation names, task IDs and tenant identifiers. Database timing covers TypeORM execution and excludes pool wait and direct pg clients. Histogram percentiles are estimates. Compare the GraphQL and database panels before deciding whether to investigate application work, database time or connection waits.

The pool gauges distinguish TypeORM (`orm`) and Better Auth (`auth`). Compare busy and idle connections with the number of callers waiting to acquire a connection. These gauges are instantaneous. Brief queues can disappear between scrapes. See [the sustained task profile](../../docs/architecture/TASK_LIST_LOAD.md) for the one-minute test.

## Run the local load profile

Use the same disposable PostgreSQL database and separate runtime and migration roles as the API end-to-end suite. Set `E2E_DATABASE_URL` and `E2E_MIGRATION_DATABASE_URL` to that database. Its name must contain `test`. Optionally set `E2E_REDIS_URL` to a dedicated Redis 7 instance. The test migrates the database, creates fixtures and leaves them in the test database. It starts its own API on a local random port. It does not take a deployment URL.

From the repository root with dependencies and shared packages built, run

```sh
TASK_LOAD_TEST=1 pnpm --filter @taskflow/api test:e2e task-load.e2e-spec.ts
```

The workload uses 16 signed-in members, one workspace and 60 tasks. After warming up each session, it alternates task detail reads and 20-task search pages for 128 requests at each concurrency level. Each worker waits for its current request before making another. The JSON lines report successful requests per second, latency percentiles in milliseconds and failures. Failed reads fail the test. An intentional missing-task request verifies error reporting outside the measured stages.

For comparisons, repeat runs with the same hardware, revision, cache settings and background traffic. The short read-only profile does not estimate sustained production capacity, write performance or large-workspace behavior.
