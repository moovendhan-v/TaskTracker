# Large task list benchmark

Run from the repository root after building the shared packages. Set the API end-to-end environment variables `E2E_DATABASE_URL` and `E2E_MIGRATION_DATABASE_URL` to the runtime and owner roles of a **fresh, disposable** PostgreSQL database with `test` in its name. Use an isolated Redis 7 instance via `E2E_REDIS_URL` for distributed cache coverage. The harness starts a local API and SMTP catcher, runs migrations, and leaves synthetic data in the test database. Use a new database for each comparison.

```sh
TASK_LOAD_TEST=mixed pnpm --filter @taskflow/api test:e2e task-mixed.e2e-spec.ts
```

The profile creates an owner and 100 signed-in members, then bulk seeds 100,000 tasks in one list in fixture scope. Setup is excluded from timing. Each stage issues 200 authenticated GraphQL requests with up to 1, 10, 25, 50 or 100 in flight. Workers wait for each response before sending another request.

- 80 detail reads check task IDs.
- 80 requests for 20-row pages across the list check the total and every returned task number in manual order.
- 40 title changes on distinct tasks check the mutation response and committed database value. The database verification runs outside the timed interval.

The test emits one JSON line per stage and fails on any request error, result mismatch or missing write. Per-operation p50 and p95 are milliseconds for successful requests. These short bursts measure contention on one shared list. They do not estimate sustained capacity, same-task write conflicts, or performance across tenants.

## Index rollout

Default pagination orders by position and then task ID. A status column between the list and position in the existing index prevents it from serving this order across statuses. The additional index preserves the existing status-specific index. It costs disk space and adds write work on inserts and changes to indexed columns.

Run migrations through the standard API migration command, which permits the concurrent index build to run outside a transaction. Monitor `pg_stat_progress_create_index` and disk headroom. A failed concurrent build can leave an invalid index. Inspect `pg_index.indisvalid` for `idx_task_list_order` before retrying. Rollback removes only this index.

The index does not eliminate the exact count or the need to walk skipped rows for deep offsets. Check both queries separately with the application role and representative workspace and space visibility settings.
