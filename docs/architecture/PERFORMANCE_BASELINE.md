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
- **A task update runs about 15 queries** (Task Management dashboard). Measured and partly fixed in
  [Writes](#writes-december-2026) below.
- **Failed queries logged their bound parameters** (ids and search text) through TypeORM's
  default logger. Fixed in this change: the API now logs the error and the SQL without parameters.

## Writes (December 2026)

Same kind of setup as above (one 4 vCPU machine; API built for production but run with
`NODE_ENV=development` and no Redis; Postgres 16 with `pg_stat_statements`), on 100k synthetic tasks in
one workspace with 4 members. Load: `scripts/perf/load.mjs --mix write`, closed model, 30 s per stage.
Mix: create 25%, priority edit 20%, status change 15%, assignment 10%, comment 15%, logged time 10%,
the 10-task bulk edit 5%. Before and after ran on the same data, machine and stages.

### What a write costs

Per request, one at a time (`pg_stat_statements` per mutation, 50 calls each, `main` before this change):

| Mutation | Request | SQL statements | Database execution |
| --- | --- | --- | --- |
| create task | 31 ms | 20 | 1.6 ms |
| edit priority | 24 ms | 16 | 0.7 ms |
| change status | 24 ms | 17 | 0.9 ms |
| assign | 27 ms | 19 | 1.1 ms |
| comment | 25 ms | 21 | 1.3 ms |
| log time | 20 ms | 14 | 0.7 ms |

Postgres executes a write in about 1 ms. The rest is 14–21 round trips, each with TypeORM building
the query and the API waiting for the answer. An edit runs: the session and user (auth), the
transaction and data scope, the task, its list, the update, all statuses, the activity row,
automation rules, the realtime notify, then for the answer subtask counts, pull requests and
blockers, and the commit.

### What limits write throughput

- **The API's single Node process.** About 100–110 writes/s from 10 virtual users on, and no more
  with 50 or 100: the API process used 95% of one core while Postgres used about 1.2 of 4. Sampled
  every 200 ms, most of the app's connections were idle (pool) or *idle in transaction*, waiting
  for the API's next statement. A CPU profile shows no single hot spot: TypeORM query building and
  hydration (about 17% of busy time), socket writes for the many small round trips (8%), Better Auth's
  per-request session lookup (about 7%) and async hooks (about 4%).
- **Task creates queued on the workspace row.** The next task number was an `UPDATE workspace`
  inside the request's transaction, so its row lock was held until that request committed (about
  ten more statements). Concurrent creates in a workspace ran one at a time: 1,052 of 1,061 lock-wait
  samples were on it, about 2.9 connections waiting on average, and creates took twice as long as
  other writes.
- **The bulk edit was ten requests in a row.** The web app's bulk bar sent one `updateTask` per task,
  so 10 tasks took 0.6 s at 10 users and 6 s at 100 (now one request, see below).
- Not limits: WAL (1–3 KB per write), and `task`'s 12 indexes (71% of updates were HOT; the rest
  change the status or assignees, which are indexed).

### Changes measured

- **Task numbers are taken apart from the request** (`TransactionalManager.commitApart`): one short
  transaction on the separate connection pool, under the request's data scope, so the workspace row
  is locked for one statement. Numbers stay unique; a create that fails after taking a number leaves
  a gap, as a deleted task does. A workspace created in the same request, or a request already holding
  the row, falls back to numbering inside the request.
- **An edit writes only the changed fields**, in one `UPDATE … RETURNING`, instead of TypeORM's
  `save`.
- **The answer uses the task's own space** (`task.space_id`, kept by a trigger) instead of loading
  every list in the workspace.

| Write mix | 10 users | 50 users | 100 users |
| --- | --- | --- | --- |
| Writes/s | 88 → 106 | 99 → 115 | 107 → 120 |
| p95, all writes (ms) | 417 → 143 | 810 → 1,349 | 1,108 → 852 |
| Create p50 / p95 (ms) | 131 / 300 → 84 / 115 | 448 / 710 → 314 / 404 | 757 / 1,006 → 599 / 715 |
| Edit p50 (ms) | 60 → 56 | 317 → 281 | 634 → 566 |
| Connections waiting on a lock (average) | 2.9 → 0.02 | | |

Every scenario's p50 and p95 improved at 50 and 100 users. The 50-user p95 over all writes rose
because it falls among the multi-second bulk-edit samples; the bulk edit itself improved (p95 3.7 s
→ 3.3 s). Statements per edit went from 16 to 15, per create from 20 to 22 (the side transaction adds
three short statements on the other pool, and the list lookup is gone).

### Next steps (not done)

1. ~~A server-side bulk edit~~: done, see [Bulk edit](#bulk-edit-december-2026).
2. ~~More API processes~~: done, see [More API processes](#more-api-processes-december-2026).
3. **Fewer round trips per write.** Candidates: the per-request session lookup (Better Auth's cookie
   cache; a security trade-off, revocation would lag by its lifetime), statuses and automation rules
   read on every write (cacheable with invalidation), and the three lookups that build a task's answer
   (subtasks, pull requests, blockers), which could be one query.

How to repeat: as in [infra/observability/README.md#load-tests](../../infra/observability/README.md#load-tests),
with `--mix write`.

## Bulk edit (December 2026)

The bulk bar now sends one `updateTasks` request (up to 100 tasks) instead of one `updateTask` per
task. The API runs it in one transaction: it locks the tasks in id order first (so two bulk edits of
overlapping tasks can't deadlock), then applies the change to each task in its own savepoint with the
same checks as a single edit. A task that can't change is reported with the reason and the others still
change; the bulk bar shows the count and keeps those tasks selected.
A bulk edit has its own per-user limit, as it does the work of many single edits: a sixth of
`RATE_LIMIT_PER_MINUTE`, at least 20 a minute (so at most 2,000 tasks a minute by default).

Same stack as [Writes](#writes-december-2026); `load.mjs --mix bulk` runs both ways of editing 10
random tasks, side by side (closed model, 30 s per stage):

| 10 tasks | 10 users | 50 users | 100 users |
| --- | --- | --- | --- |
| Ten `updateTask` calls, p50 / p95 (ms) | 536 / 828 | 3,138 / 3,870 | 6,442 / 7,188 |
| One `updateTasks`, p50 / p95 (ms) | 260 / 559 | 569 / 931 | 936 / 1,459 |

Under load most of the old cost was queueing: each of the ten requests waited its turn again. The
first run without the up-front lock had 5 deadlocks in about 1,000 bulk requests (random overlapping
tasks); with it, none.

## More API processes (December 2026)

`API_WORKERS` (default 1, or `auto` for one per core, at most 8) runs that many API processes on one
host, sharing the port through Node's cluster module. The first process starts no app of its own:
it forks the workers, replaces one that exits, passes a shutdown signal on to all of them, and, with
`METRICS_PORT`, serves their metrics summed. Everything that must agree across processes already
goes through Postgres or Redis (cache, rate limits, live editing relay, background jobs with locks),
so more than one needs `REDIS_URL`. The first-run setup token is the same in every process.

Measured with the write mix, 100k tasks, 100 virtual users, Redis on:

| Setup | Writes/s | API CPU | Postgres CPU |
| --- | --- | --- | --- |
| All on one 4-core machine, 1 process | 156 | 89% | 138% |
| All on one 4-core machine, 4 processes | 144 | 166% | 150% |
| API on 2 cores of its own, 1 process | 185 | 101% | 137% |
| API on 2 cores of its own, 2 processes | 220 (+19%) | 150% | 166% |

- With everything sharing one machine, more processes don't help: the machine was 98% busy (API,
  Postgres, Docker's port proxy, the load generator), so they only take CPU from Postgres.
- Given its own cores (cores 0–1 for the API; Postgres, Redis and the load generator on 2–3, without
  Docker's port proxy in between), one process tops out at one core (101%). A second process gave 19%
  more writes per second (22% at 50 users), until Postgres' two cores were full (about 190% of 200%).
- So: more API processes pay off when the API has cores to spare and Postgres has headroom; on a
  machine where Postgres shares the cores, it is the next limit.

## Latency budget (December 2026)

Target: API answers in 20–100 ms. `scripts/perf/latency.mjs` times each operation (p50/p90/p95/p99)
against a budget; `--cold` edits a task before each timed read, so cached reads miss the cache as they
do in a busy workspace. Same 100k-task workspace, API with Redis, one process.

Cache hits (repeated reads) and writes, p95 in ms:

| | 1 at a time | 10 at once |
| --- | --- | --- |
| me, lists, members, statuses, subtasks | 9–12 | 29–33 |
| task detail, comments | 14–15 | 42–50 |
| list page, filters, My Tasks, search (cached) | 9–10 | 33–51 |
| chat messages, cursor list page | 16–19 | 44–66 |
| edit, status change, assign | 25–30 | 63–77 |
| create task, comment | 34–35 | 89–90 |
| notifications (71k unread for one user, from load tests) | 71 | 218 |

Cache misses, 1 at a time, p95 in ms: lists, members, statuses 11–13; task detail 20; comments 25;
cursor list page 21; list page with total 84; My Tasks 102; filtered space 172 → **153** (this change:
filter by `task.space_id`, no join with lists, so no `DISTINCT` and `COUNT(DISTINCT)`); text search **730**.

Under the mixed load (10 users), text search was **67% of database time** (rows about 1 s, count about
0.9 s) and every other read queued behind it: the cursor list page, 20 ms alone, averaged 600 ms.
Everything else meets the budget at 10 concurrent users. Buffer cache hit rate was 99.98%, no deadlocks
or temporary files.

What is left over budget, and why:
- **Text search** could not use the trigram index under row-level security (`ILIKE` is not leakproof),
  so it scanned the workspace's tasks. Fixed by the search index below.
- **Exact totals over large sets** (a 35k-task list, 18k assigned tasks): counting costs about 1.4 µs
  per row under the RLS policy. Tried and rejected here: covering indexes (50 → 42 ms, and My Tasks got
  a worse plan, 35 → 260 ms) and evaluating the policy's settings once per query (the helpers stopped
  being inlined: 50 → 370 ms). The cursor-paged list, which needs no total, stays at about 20 ms; capped
  or estimated totals would do the same for the others, a product decision.

## Text search through a search index (December 2026)

Postgres applies RLS policies before any condition that isn't leakproof, and of the operators that could
drive a substring index (`ILIKE`, trigram `%`, array `@>`, full-text `@@`) only plain `=` is. Marking one
leakproof needs a superuser, and `task` forces RLS even for its owner. So the searchable text (title and
`#number`) is copied to `task_search_index`, which has the trigram index and:

- **no privileges for the runtime role** (revoked in the migration; reading it is refused), and a tenant
  policy (enabled, not forced) in case a role is granted access later;
- one way in: `task_search_ids(workspace, pattern)`, `SECURITY DEFINER` with a pinned `search_path`,
  which returns candidate ids only for the workspace the transaction is scoped to (the tenant_isolation
  rule) and nothing without a scope;
- a trigger that keeps it current on insert and on changes to the title or number; deleting a task
  deletes its row.

The search query still reads `task` with RLS (space rules included) and the original `ILIKE`; the
function only narrows the rows Postgres looks at, so results and totals are exactly as before. Checked as
the runtime role on 137k tasks: identical counts with and without the index (10,000; 5,000 with a space
denied, from 10,000 candidates; 1,176 by number), a foreign or missing scope returns nothing. The startup
RLS check (and its e2e test) now counts a tenant table as unprotected only if the runtime role can read or
change it.

| | Before | After |
| --- | --- | --- |
| Database: a task number (`#4242`) | 324 ms | 0.8–2 ms |
| Database: most of one title | 361 ms | 3–4 ms |
| Database: a term in 10% of tasks (`billing`, ~13.7k matches) | 431 ms | 68–74 ms |
| API p95, selective search, cold, 1 / 10 at once | (730 ms for any search) | 28 / 78 ms |
| API p95, broad search, cold, 1 / 10 at once | 730 / ~1,900 ms | 246 / 740 ms |

Broad terms stay over budget: thousands of matches still have to be sorted and counted under RLS (the
same cost as other large totals). Real titles are far more varied than the synthetic ten phrases.
