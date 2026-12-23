# TaskFlow observability

Optional Docker Compose profiles that add metrics, dashboards, alerts, logs and a trace store to
the stack in [`infra/docker`](../docker) (and the self-hosted stack in [`infra/selfhost`](../selfhost)).
The app runs the same with every profile off: nothing here is started by `pnpm infra:up`.

| Profile | Adds | Use it for |
| --- | --- | --- |
| `monitoring` | Prometheus, Alertmanager, Grafana, PostgreSQL exporter, Redis exporter | API, GraphQL, database, cache and job metrics, alerts |
| `monitoring-extended` | the above, plus Node Exporter, cAdvisor (through a read-only Docker API proxy), Loki and Alloy | host and container resources, container logs |
| `tracing` | the core profile, plus the OpenTelemetry Collector and Tempo | a trace store, ready for OTLP (the API does not export traces yet) |

## Start and stop

1. Fill in the monitoring section of `.env` (see [`.env.example`](../../.env.example)): `METRICS_TOKEN`,
   `GRAFANA_ADMIN_PASSWORD`, `GRAFANA_SECRET_KEY`, `MONITOR_DB_PASSWORD` and `REDIS_MONITOR_PASSWORD`.
   Generate each with `openssl rand -hex 32`. Nothing has a default password; a container whose
   secret is missing or too short stops at start and says which.
2. Recreate the app containers once, so the API serves metrics and Postgres and Redis load the
   monitoring settings: `pnpm infra:up`.
3. Start a profile:

```bash
pnpm monitoring:up
```

```bash
pnpm monitoring:up:extended
```

```bash
pnpm monitoring:up:tracing
```

Grafana is on <http://localhost:3001> (`GRAFANA_ADMIN_USER` / `GRAFANA_ADMIN_PASSWORD`). The
dashboards are in the **TaskFlow** folder. Stop the monitoring containers, keeping the app and the
stored metrics, with `pnpm monitoring:down`; `pnpm infra:down` stops everything. Self-hosted:
`docker compose -f infra/selfhost/docker-compose.monitoring.yml --profile monitoring up -d`.

Validate the configuration (Prometheus rules and alert unit tests, Alertmanager for each receiver,
dashboard drift) with `pnpm monitoring:check`. After changing
[`grafana/build-dashboards.mjs`](grafana/build-dashboards.mjs), regenerate the dashboards with
`node infra/observability/grafana/build-dashboards.mjs`.

## How it fits together

```mermaid
flowchart LR
  subgraph app[App - backend network]
    web[web / nginx] --> api[API]
    api --> pg[(Postgres)]
    api --> redis[(Redis)]
  end
  subgraph mon[monitoring network - internal]
    pgx[postgres-exporter]
    rx[redis-exporter]
    prom[Prometheus]
  end
  subgraph query[monitoring-query network - internal]
    am[Alertmanager]
    loki[Loki]
    tempo[Tempo]
  end
  prom -- "bearer token, :9464" --> api
  prom --> pgx --> pg
  prom --> rx --> redis
  prom --> am
  graf[Grafana] --> prom
  graf --> loki
  graf --> tempo
  am -. "optional: Slack / email" .-> out((outside))
  user((you)) -- "127.0.0.1:3001, login" --> graf
```

```mermaid
flowchart LR
  subgraph extended[monitoring-extended]
    ne[node-exporter] -->|/proc /sys / read-only| host[(host)]
    cad[cAdvisor] --> proxy[docker-socket-proxy<br/>GET only] -->|docker.sock read-only| host
    alloy[Alloy] -->|container json logs, read-only| host
    alloy -->|redacted| loki[Loki]
  end
  subgraph tracing
    otel[OTel Collector<br/>drops SQL, URLs, IPs, user ids] --> tempo[Tempo]
  end
```

## Security model

- **No public metrics.** Only Grafana publishes a port, on `127.0.0.1` by default. Prometheus,
  Alertmanager, Loki, Tempo and the exporters are reachable only on internal Docker networks
  (`internal: true`, no route out). Reach them through Grafana, or for a one-off look with
  `docker compose -f infra/docker/docker-compose.yml exec prometheus wget -qO- localhost:9090/api/v1/targets`.
- **The API's metrics need a token.** In the stack the listener binds `0.0.0.0:9464` on the
  internal `monitoring` network and answers `401` without `Authorization: Bearer $METRICS_TOKEN`
  (compared in constant time). The public port 3000 has no `/metrics`. Outside Docker the listener
  stays on loopback, and the API refuses to start bound elsewhere without a token. Prometheus gets
  the token from its environment and writes it to a tmpfs file, never to disk or its command line.
- **Authenticated Grafana.** Anonymous access, sign-up and basic auth are off, cookies are
  `SameSite=strict` (and `Secure` with `GRAFANA_COOKIE_SECURE=true` behind HTTPS), plugin installs,
  analytics and update checks are off, and a CSP is set.
- **Least-privilege database login.** `postgres-monitor-role` (a one-shot container) creates
  `MONITOR_DB_USER` with `pg_monitor` and `CONNECT` only: no superuser, no `BYPASSRLS`, three
  connections at most, with statement and lock timeouts. It cannot read app tables (`permission
  denied for table task`). It also enables `pg_stat_statements`.
- **Least-privilege Redis login.** The `monitor` ACL user can run only the info commands the
  exporter needs (`INFO`, `PING`, `SLOWLOG`, `LATENCY`, `MEMORY STATS`, `CONFIG GET`, `CLIENT LIST|INFO|SETNAME`...)
  and no key commands (`GET`, `KEYS` and `FLUSHALL` return `NOPERM`).
- **Bounded, safe labels.** Metric labels are fixed sets: route groups, GraphQL root field names
  from the schema (unknown names become `other`), error codes, outcomes, pool names. Never SQL,
  variables, ids, emails or titles. `pg_stat_statements` panels show query ids and timings only.
- **Logs are redacted** by Alloy before Loki stores them: bearer and basic credentials, password,
  secret, token, API key and authorization values, credentials in URLs and email addresses.
- **Traces are scrubbed** by the collector: SQL text, GraphQL documents, URLs and query strings,
  client IPs and user ids are deleted before Tempo stores a span.
- **Host access is opt-in and read-only.** Only `monitoring-extended` touches the host:
  Node Exporter (read-only `/proc`, `/sys`, `/`, no capabilities, runs as nobody), Alloy (read-only
  container log files, no capabilities) and cAdvisor through a proxy that allows only `GET` on
  containers, info and version. Container inspect output includes environment variables, so run
  that profile only on hosts you control.
- **Monitoring failures never break the app.** The app depends on no monitoring container. A
  failing metrics listener is logged and the API keeps serving; cache and job metrics never throw.
- **Bounded storage.** Prometheus keeps `PROMETHEUS_RETENTION_TIME` (15d) or
  `PROMETHEUS_RETENTION_SIZE` (4GB), whichever is hit first; Loki `LOKI_RETENTION` (7 days) with
  ingestion limits; Tempo `TEMPO_RETENTION` (3 days); Alertmanager 5 days. Every container has CPU
  and memory limits, and Docker log files are capped at 5 × 10 MB per container.

## Dashboards

Provisioned from [`grafana/dashboards`](grafana/dashboards) (generated, do not edit by hand):

| Dashboard | Shows |
| --- | --- |
| Application Overview | request rate, p50/p95/p99 latency, 5xx and GraphQL error ratio, in-flight requests, CPU, memory, event-loop lag, DB pool use and waiters, alerts firing |
| GraphQL Performance | p95 by root field, slowest fields, errors by field and code, DB queries per operation (N+1), response sizes |
| PostgreSQL | connections by state, transactions, cache hit ratio, rows touched, locks, deadlocks, long transactions, autovacuum, table and index I/O, top `pg_stat_statements` by time (query ids only) |
| Redis | memory vs limit, hit ratio, app cache hits/misses/fills, invalidations, cache errors, commands and latency, clients, evictions |
| Task Management | task read latency by query kind (search or window), scope, page depth and filter kind, task mutation latency and errors |
| Background Jobs | run duration and outcome per job, items by outcome, due backlog and its oldest age, time since the last success |
| Infrastructure | host CPU, memory, disk and network, container CPU and memory vs limits, restarts, scrape targets, Prometheus, Loki and Grafana health, recent error logs |

Every dashboard links to the others and keeps the time range.

## Alerts

Rules are in [`prometheus/rules/alerts.yml`](prometheus/rules/alerts.yml), with unit tests in
[`prometheus/tests`](prometheus/tests). Each threshold is a `taskflow:threshold:*` series written at
start from an `ALERT_*` variable (see `.env.example`), so you change one in `.env` and restart
Prometheus, and dashboards can draw the same line. A non-numeric value stops Prometheus at start.

- Rate and latency alerts need a minimum of traffic (`ALERT_MIN_REQUESTS_PER_SECOND`,
  `ALERT_MIN_QUERIES_PER_SECOND`), and every alert must hold for a window (`for:` 1–15 minutes), so
  a quiet night or one slow request pages no one.
- Covered: API down, any target down, GraphQL p95 latency, server error ratio, API CPU and memory,
  DB pool saturation, Postgres connections, slow queries, deadlocks, Redis memory, evictions (info),
  cache errors, job failures, webhook delivery failures, stale job backlog, stalled jobs, host CPU,
  memory and disk, container restarts.
- While the API is down, its latency and error alerts are suppressed.

Notifications go nowhere by default (`ALERT_RECEIVER=none`): alerts show in Grafana and
Alertmanager only. Set `ALERT_RECEIVER=slack` with `SLACK_WEBHOOK_URL`, or `email` with the
`ALERT_EMAIL_*` and `ALERT_SMTP_*` values, then restart Alertmanager. Values are checked against
strict patterns before they go into the config, and the webhook URL and SMTP password are written to
tmpfs files. `info` alerts are never sent.

## Load tests

[`scripts/perf`](../../scripts/perf) holds a repeatable profile for a **local, disposable** stack.
Never point it at production.

1. Seed the demo workspace (`SEED_DEMO`), then add synthetic tasks, as the database superuser of
   that stack only:

```bash
docker compose -f infra/docker/docker-compose.yml cp scripts/perf/seed-tasks.sql postgres:/tmp/seed-tasks.sql
```

```bash
docker compose -f infra/docker/docker-compose.yml exec postgres psql -U postgres -d taskflow -v workspace=<workspace id> -v tasks=100000 -v confirm=synthetic -f /tmp/seed-tasks.sql
```

2. Raise the per-user GraphQL limit on that stack only, or the run measures the rate limiter:
   `RATE_LIMIT_PER_MINUTE=100000 pnpm infra:up`. Put it back afterwards.
3. Run the profile (closed model: each virtual user waits for its response). It needs a CAPTCHA
   setup that accepts its token; by default it sends Cloudflare's test token, which pairs with the
   Turnstile test secret.

```bash
LOAD_PASSWORD='<SEED_PASSWORD>' node scripts/perf/load.mjs --users avery@example.com,jordan@example.com,sam@example.com,kai@example.com --stages 10,50,100,250 --duration 30 --mix mixed --out before.json
```

The report gives successful requests per second and p50/p95/p99 per scenario (first page, deep
page, cursor walk, filtered, text search, My Tasks, detail, update, a 10-task bulk edit) and stage.
`--mix write` runs writes only (creates, edits, status changes, assignments, comments, logged time
and the bulk edit), for the database's write path.
Compare runs on the same machine, data and revision; watch the dashboards while it runs. Results
are in [docs/architecture/PERFORMANCE_BASELINE.md](../../docs/architecture/PERFORMANCE_BASELINE.md).

The API end-to-end suite also has a short read-only profile with no Docker stack:
`TASK_LOAD_TEST=1 pnpm --filter @taskflow/api test:e2e task-load.e2e-spec.ts` (see
[TASK_LIST_LOAD.md](../../docs/architecture/TASK_LIST_LOAD.md)).

## Troubleshooting

| Symptom | Check |
| --- | --- |
| A monitoring container exits at once | `docker compose logs <service>`: the start scripts name the missing or too-short variable |
| `taskflow-api` target down, `401` | `METRICS_TOKEN` differs between the API and Prometheus: recreate both (`pnpm infra:up`, then `pnpm monitoring:up`) |
| `taskflow-api` target down, connection refused | The API was started before `METRICS_TOKEN` was set: `pnpm infra:up` recreates it with the listener |
| Postgres panels empty, exporter logs `password authentication failed` | `postgres-monitor-role` did not run or `MONITOR_DB_PASSWORD` changed: `docker compose up postgres-monitor-role` |
| No `pg_stat_statements` data | Postgres must be recreated once with the monitoring command line: `pnpm infra:up` |
| Redis exporter logs `NOPERM` or `WRONGPASS` | Redis must be recreated after `REDIS_MONITOR_PASSWORD` is set or changed, and the password must be letters and digits |
| No container panels, cAdvisor logs `Registration of the docker container factory failed: ... containerd` | The host uses Docker's containerd image store (`docker info`: Storage Driver `overlayfs`). Use the `overlay2` driver, or opt in to [`docker-compose.cadvisor-containerd.yml`](docker-compose.cadvisor-containerd.yml), which mounts the containerd socket (root-equivalent; read its header first) |
| No container panels after a proxy restart | cAdvisor looks for Docker once at start: `docker compose restart cadvisor` |
| No logs in Loki | Docker must use the `json-file` log driver (the default) and Alloy needs read access to `/var/lib/docker/containers` |
| Grafana login loops | Behind HTTPS set `GRAFANA_ROOT_URL` to the public URL and `GRAFANA_COOKIE_SECURE=true` |
| An alert never fires in a quiet environment | Rate-based alerts need the minimum traffic; check `taskflow:threshold:*` in Grafana Explore |
| Metrics series missing for a counter | Labelled counters appear after their first increment (for example cache errors, job items) |
