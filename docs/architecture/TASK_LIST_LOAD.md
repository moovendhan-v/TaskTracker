# Large task list benchmark

Run from the repository root after building the shared packages. Set the API end-to-end environment variables `E2E_DATABASE_URL` and `E2E_MIGRATION_DATABASE_URL` to the runtime and owner roles of a **fresh, disposable** PostgreSQL database with `test` in its name. Use an isolated Redis 7 instance via `E2E_REDIS_URL` for distributed cache coverage. The harness starts a local API and SMTP catcher, runs migrations, and leaves synthetic data in the test database. Use a new database for each comparison.

```sh
TASK_LOAD_TEST=mixed pnpm --filter @taskflow/api test:e2e task-mixed.e2e-spec.ts
```

The profile creates an owner and 100 signed-in members, then bulk seeds 100,000 tasks in one list in fixture scope. The fixture owner runs ANALYZE after seeding so the planner sees the full list before timing. Setup is excluded from timing. Each stage issues 200 authenticated GraphQL requests with up to 1, 10, 25, 50 or 100 in flight. Workers wait for each response before sending another request.

- 80 detail reads check task IDs.
- 80 requests for 20-row pages across the list check the total and every returned task number in manual order.
- 40 title changes on distinct tasks check the mutation response and committed database value. The database verification runs outside the timed interval.

The test emits one JSON line per stage and fails on any request error, result mismatch or missing write. Per-operation p50 and p95 are milliseconds for successful requests. These short bursts measure contention on one shared list. They do not estimate sustained capacity, same-task write conflicts, or performance across tenants.

## Index rollout

Default pagination orders by position and then task ID. A status column between the list and position in the existing index prevents it from serving this order across statuses. The additional index preserves the existing status-specific index. It costs disk space and adds write work on inserts and changes to indexed columns.

Run migrations through the standard API migration command, which permits the concurrent index build to run outside a transaction. Monitor `pg_stat_progress_create_index` and disk headroom. A failed concurrent build can leave an invalid index. Inspect `pg_index.indisvalid` for `idx_task_list_order` before retrying. Rollback removes only this index.

For later pages in manual ascending order, the repository selects only matching IDs with a window count, then joins those IDs back to fetch the full page. The query keeps the original filters, visibility rules and ID tie-breaker. A page past the end falls back to an exact count. Other sort orders and cross-list searches use the existing query path.

## Local results

One paired run on four shared CPU cores with PostgreSQL 16 and Redis 7. Both builds include PRs #166 through #170 at fbec633, dd4d199, d23c6cf, 50c093d and 9b41c85. The second adds this migration and repository change. Each used a separate fresh database with refreshed statistics.

| Concurrency | Requests/s before | Requests/s after | List p95 before (ms) | List p95 after (ms) | Edit p95 before (ms) | Edit p95 after (ms) |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 7 | 12 | 363 | 224 | 37 | 34 |
| 10 | 23 | 45 | 745 | 419 | 137 | 92 |
| 25 | 25 | 48 | 1359 | 706 | 1012 | 349 |
| 50 | 27 | 49 | 2310 | 1195 | 2257 | 918 |
| 100 | 28 | 51 | 3907 | 2145 | 3394 | 1783 |

Both runs completed all 1,000 requests and verified 200 edits each. A representative query plan at offset 50,000 still used a sequential scan after ANALYZE. Sorting the narrow result spilled 4,120 kB instead of 21,672 kB. The first-page query used the new index. At higher concurrency the revised run plateaued near 50 requests/s. Counting all visible rows and walking deep offsets remain expensive.
