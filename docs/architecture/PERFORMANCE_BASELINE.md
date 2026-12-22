# Task performance baseline (December 2026)

Measured on an isolated local Docker Compose stack with synthetic data, never production. How to
repeat it: [infra/observability/README.md#load-tests](../../infra/observability/README.md#load-tests).

## Setup

- One machine: 4 vCPU, 16 GB, Docker 29 (containerd image store), cgroup v1. Everything (API,
  web, Postgres 16, Redis 7, the monitoring profiles and the load generator) shares it, so absolute
  numbers are low; compare runs with each other, not with production.
- API: one Node process (production build), database pool of 10, statement timeout 10 s,
  `RATE_LIMIT_PER_MINUTE=100000` for the run only (the default 120 would cap each user at 2 req/s).
- Data: the demo workspace plus synthetic tasks from `scripts/perf/seed-tasks.sql`, **all in one
  workspace** (4 lists, 4 members), the worst case for per-workspace queries. Titles use 10 phrases,
  so a text search matches about 10% of tasks, which is less selective than real titles.
- Load: `scripts/perf/load.mjs --mix mixed`, 4 signed-in users shared by the virtual users, closed
  model (each virtual user waits for its response), stages of 10, 50, 100 and 250 virtual users.
  Mix: first page 25%, detail 15%, deep page, cursor walk (3 keyset pages), filtered, text search
  and My Tasks 10% each, single update 8%, 10-task bulk edit 2%.
- Not covered yet: multiple workspaces, permission-restricted members, cold versus warm cache
  runs, sustained hour-long runs and monitoring overhead. The load generator supports the first
  two through `--users` and `--workspace`; they need seeded fixtures.

## Results

Requests per second and latency in milliseconds over all scenarios.

| Tasks | Users | req/s | p50 | p95 | p99 | Failed |
| --- | --- | --- | --- | --- | --- | --- |
| 10k | 10 | 51.5 | 146 | 378 | 1,301 | 0 |
| 10k | 50 | 69.3 | 536 | 1,596 | 4,850 | 0 |
| 10k | 100 | 71.9 | 1,054 | 3,082 | 9,920 | 0 |
| 10k | 250 | 71.7 | 2,585 | 7,589 | 15,460 | 0 |
| 100k (before) | 10 / 50 / 100 / 250 | 25.5 / 25.1 / 24.8 / 25.4 | | 1,645 / 3,816 / 8,437 / 21,267 | | 0 |
| 100k (after) | 10 / 50 / 100 / 250 | 33.2 / 31.3 / 32.4 / 33.5 | | 1,533 / 3,198 / 6,306 / 16,038 | | 0 |
| 1M (after) | 10 | 3.0 | 1,088 | 14,188 | 15,790 | 18 |
| 1M (after) | 50 | 3.0 | 11,026 | 31,925 | 41,672 | 15 |
| 1M (after) | 100 | 2.4 | 31,467 | 79,188 | 82,778 | 30 |
| 1M (after) | 250 | 2.7 | 70,919 | 129,593 | 129,774 | 49 |

At 1M tasks, 10 users, by scenario (p50 / p95 ms): detail 31 / 166, single update 52 / 72,
**cursor walk 99 / 437**, bulk edit of 10 tasks 398 / 917, first page 1,116 / 1,529, filtered
1,637 / 3,628, deep page 1,796 / 2,447, My Tasks 7,022 / 7,698 (18 of 20 hit the statement
timeout), text search 14,378 / 17,554. All failures were the 10 s statement timeout on
`searchTasks`: the database shed the work, and the error-rate panel and alert saw it.

## What limits throughput

- **10k:** the API's database pool. Prometheus showed 10 of 10 connections busy and up to 234
  requests waiting, while Postgres used 1.8 of 4 cores and the API one core. Throughput flattens
  at about 70 req/s from 50 users. `DATABASE_POOL_MAX` is now configurable; the effect of a larger
  pool was not measured yet.
- **100k and above:** query cost. `pg_stat_statements` at 100k, share of database time: text search
  rows 26% and count 24%, My Tasks rows 16% and count 14%, list counts 8%. Every offset page runs a
  full `COUNT`, and work grows with the workspace.

## Changes measured

### My Tasks status filter (in this change)

`statusCategory` was filtered with a correlated subquery that `NOT IN` repeated, so Postgres
looked up each task's status twice per row, with row-level security checked each time. The filter
now runs once on the small status table (`status_id IN (SELECT id FROM task_status WHERE …)`,
the `filterThrough` field option). Results are identical (checked: 14,284 and 142,854 tasks).

| | 100k | 1M |
| --- | --- | --- |
| My Tasks count, `EXPLAIN ANALYZE` as the app role | 164 → 44 ms | 1,550 → 430 ms (3 runs each) |
| My Tasks statements under load (rows + count, mean) | 494 + 436 → 153 + 113 ms | |
| My Tasks p95 under load, 10 / 50 / 100 / 250 users | −68% / −42% / −35% / −21% | |
| All scenarios, req/s at 10 / 50 / 100 / 250 users | 25.5 → 33.2 / 25.1 → 31.3 / 24.8 → 32.4 / 25.4 → 33.5 | |

The 100k runs used the same data, users, mix and stages; the "after" image differed only by this
change.

## Findings not changed yet

- **Text search cannot use the trigram index under row-level security.** The same count takes
  2.5 ms as the table owner (bitmap scan on `idx_task_title_trgm`) and 230 ms as the app role
  (sequential scan) at 100k. `ILIKE` is not leakproof, so Postgres must apply the RLS policy first
  and cannot use the predicate as an index condition. Fixes are security decisions: marking the
  operator's function leakproof (superuser only; not possible on most managed Postgres), or a
  policy-aware search function. Both need a review of the RLS model before anyone does them.
- **Offset pages cost a full count each time.** Keyset reads (`taskWindow`) stay at about 100 ms
  p50 at 1M while offset pages take 1.1–1.8 s. Next step: keyset pagination and a deferred or
  cached total for My Tasks and workspace or space search, which needs API and web changes.
- **My Tasks at 1M** still times out: one member has about 187k open tasks, which are sorted
  before the limit. Keyset pagination fixes this too.
- **A task update runs about 15 queries** (Task Management dashboard). Worth a look before a
  server-side bulk update, which today the web app does as one `updateTask` per task.
- **Failed queries logged their bound parameters** (ids and search text) through TypeORM's
  default logger. Fixed in this change: the API now logs the error and the SQL without parameters.
