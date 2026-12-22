import pg from 'pg';
import { expect, it } from 'vitest';
import { TestUser } from './support/api-client.js';
import { addMember, createWorkspace, type WorkspaceFixture } from './support/fixtures.js';
import { testDatabaseUrls } from './support/test-env.js';
import { inPlatform } from './support/organizations.js';

const size = 100_000;
const stages = [1, 10, 25, 50, 100];
const requests = 200;
const pageSize = 20;
const detail = 'query($w: ID!, $t: ID!) { task(workspaceId: $w, taskId: $t) { id title priority status { name } } }';
const list = 'query($w: ID!, $l: ID!, $q: ResourceQueryInput!) { searchTasks(workspaceId: $w, listId: $l, query: $q) { total items { number title priority status { name } } } }';
const update = 'mutation($w: ID!, $t: ID!, $title: String!) { updateTask(workspaceId: $w, taskId: $t, input: { title: $title }) { id title } }';

// Seed only the disposable fixture with SQL. All timed operations use real user sessions.
async function seed(ws: WorkspaceFixture) {
  return inPlatform(async (db) => {
    await db.query(
      `INSERT INTO task (workspace_id, space_id, list_id, status_id, created_by_id, number, title, priority, position)
       SELECT $1, $2, $3, $4, $5, n, 'Fixture ' || n, 'none', n * 1024
       FROM generate_series(1, $6::int) n`,
      [ws.workspaceId, ws.spaceId, ws.listId, ws.statuses['To do'], ws.owner.id, size],
    );
    await db.query('UPDATE workspace SET next_task_number = $2 WHERE id = $1', [ws.workspaceId, size + 1]);
    const sample = await db.query<{ id: string }>(
      'SELECT id FROM task WHERE workspace_id = $1 AND number <= $2 ORDER BY number',
      [ws.workspaceId, requests * stages.length],
    );
    return sample.rows.map((row) => row.id);
  });
}

function latency(samples: number[]) {
  samples.sort((a, b) => a - b);
  const percentile = (p: number) => Math.round(samples[Math.ceil(samples.length * p) - 1] ?? 0);
  return { count: samples.length, p50Ms: percentile(0.5), p95Ms: percentile(0.95) };
}

it.skipIf(process.env['TASK_LOAD_TEST'] !== 'mixed')('profiles mixed task traffic on the local test API', async () => {
  const ws = await createWorkspace();
  const users: TestUser[] = [];
  for (let i = 0; i < Math.max(...stages); i++) {
    const user = await TestUser.signUp('Mixed reader ' + i);
    await addMember(ws, user, 'Member');
    users.push(user);
  }
  const ids = await seed(ws);
  expect(ids).toHaveLength(requests * stages.length);
  // Plan against the full fixture from the first request instead of racing autoanalyze.
  const owner = new pg.Client({ connectionString: testDatabaseUrls().migration });
  await owner.connect();
  try {
    await owner.query('ANALYZE task');
  } finally {
    await owner.end();
  }
  const w = ws.workspaceId;
  for (const [stage, concurrency] of stages.entries()) {
    const timings = { detail: [] as number[], list: [] as number[], update: [] as number[] };
    const writes = new Map<string, string>();
    const errors: unknown[] = [];
    const start = performance.now();
    await Promise.all(Array.from({ length: concurrency }, async (_, worker) => {
      for (let i = worker; i < requests; i += concurrency) {
        const user = users[i % users.length]!;
        const t = ids[stage * requests + i]!;
        const began = performance.now();
        try {
          if (i % 5 === 0) {
            const title = 'Edited ' + stage + '-' + i;
            const result = await user.data<{ updateTask: { id: string; title: string } }>(update, { w, t, title });
            if (result.updateTask.id !== t || result.updateTask.title !== title) throw new Error('Incorrect edit response');
            writes.set(t, title);
            timings.update.push(performance.now() - began);
          } else if (i % 5 <= 2) {
            const page = 1 + (i * 997) % (size / pageSize);
            const result = await user.data<{ searchTasks: { total: number; items: { number: number }[] } }>(list, {
              w, l: ws.listId, q: { pageSize, page },
            });
            const { total, items } = result.searchTasks;
            if (total !== size || items.length !== pageSize || items.some((item, j) => item.number !== (page - 1) * pageSize + j + 1)) {
              throw new Error('Incorrect page');
            }
            timings.list.push(performance.now() - began);
          } else {
            const result = await user.data<{ task: { id: string } }>(detail, { w, t });
            if (result.task.id !== t) throw new Error('Incorrect detail');
            timings.detail.push(performance.now() - began);
          }
        } catch (error) {
          errors.push(error);
        }
      }
    }));
    const elapsed = performance.now() - start;
    const persisted = await inPlatform((db) => db.query<{ id: string; title: string }>(
      'SELECT id, title FROM task WHERE workspace_id = $1 AND id = ANY($2::uuid[])', [w, [...writes.keys()]],
    ));
    const verified = persisted.rows.filter((row) => writes.get(row.id) === row.title).length;
    const report = {
      concurrency, requests, errors: errors.length, verified,
      successPerSecond: Math.round((requests - errors.length) * 1000 / elapsed),
      detail: latency(timings.detail), list: latency(timings.list), update: latency(timings.update),
    };
    process.stdout.write(JSON.stringify(report) + '\n');
    if (errors.length) throw errors[0];
    expect(verified).toBe(requests / 5);
  }
}, 600_000);
