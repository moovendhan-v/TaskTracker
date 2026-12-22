import { expect, inject, it } from 'vitest';
import { TestUser } from './support/api-client.js';
import { addMember, createWorkspace } from './support/fixtures.js';

const detail = 'query($w: ID!, $t: ID!) { task(workspaceId: $w, taskId: $t) { id title priority status { name } } }';
const list = 'query($w: ID!, $l: ID!, $q: ResourceQueryInput!) { searchTasks(workspaceId: $w, listId: $l, query: $q) { total items { id title priority status { name } } } }';
const stages = [1, 4, 8, 16];
const requests = 128;

it.skipIf(process.env['TASK_LOAD_TEST'] !== '1')('profiles authenticated task reads on the local test API', async () => {
  const ws = await createWorkspace();
  const users: TestUser[] = [];
  for (let i = 0; i < Math.max(...stages); i++) {
    const user = await TestUser.signUp('Reader ' + i);
    await addMember(ws, user, 'Member');
    users.push(user);
  }

  const scope = { w: ws.workspaceId, l: ws.listId };
  const ids: string[] = [];
  for (let i = 0; i < 60; i++) {
    const result = await ws.owner.data<{ createTask: { id: string } }>(
      'mutation($w: ID!, $l: ID!, $title: String!) { createTask(workspaceId: $w, listId: $l, input: { title: $title }) { id } }',
      { ...scope, title: 'Load fixture ' + i },
    );
    ids.push(result.createTask.id);
  }

  async function read(user: TestUser, i: number) {
    if (i % 2) {
      const id = ids[Math.floor(i / 2) % ids.length]!;
      const result = await user.data<{ task: { id: string } }>(detail, { w: ws.workspaceId, t: id });
      return result.task.id === id;
    }
    const result = await user.data<{ searchTasks: { total: number; items: unknown[] } }>(list, {
      ...scope, q: { pageSize: 20, page: 1 + (i / 2) % 3 },
    });
    return result.searchTasks.total === ids.length && result.searchTasks.items.length === 20;
  }

  for (const [i, user] of users.entries()) expect(await read(user, i)).toBe(true);
  for (const concurrency of stages) {
    const samples: number[] = [];
    const failures: unknown[] = [];
    const start = performance.now();
    await Promise.all(Array.from({ length: concurrency }, async (_, worker) => {
      for (let i = worker; i < requests; i += concurrency) {
        const began = performance.now();
        try {
          if (!await read(users[i % users.length]!, i)) throw new Error('Unexpected task response');
          samples.push(performance.now() - began);
        } catch (error) {
          failures.push(error);
        }
      }
    }));
    const elapsed = performance.now() - start;
    samples.sort((a, b) => a - b);
    const percentile = (p: number) => Math.round(samples[Math.ceil(samples.length * p) - 1] ?? 0);
    const report = {
      concurrency, requests, errors: failures.length,
      successPerSecond: Math.round(samples.length * 1000 / elapsed),
      p50Ms: percentile(0.5), p95Ms: percentile(0.95), p99Ms: percentile(0.99),
    };
    process.stdout.write(JSON.stringify(report) + '\n');
    if (failures.length) throw failures[0];
  }

  // A missing task is a GraphQL error even when the HTTP transport succeeds.
  const missing = await ws.owner.gql(detail, { w: ws.workspaceId, t: ws.listId });
  expect(missing.status).toBe(200);
  expect(missing.errors?.length).toBeGreaterThan(0);
  const endpoint = 'http://127.0.0.1:' + inject('apiEnv')['METRICS_PORT'];
  const scrape = await fetch(endpoint + '/metrics');
  expect(scrape.status).toBe(200);
  const body = await scrape.text();
  expect(body).toContain('taskflow_db_query_duration_seconds_count{outcome="ok"}');
  expect(body).toContain('taskflow_graphql_duration_seconds_count{operation="query",outcome="ok"}');
  expect(body).toContain('taskflow_graphql_duration_seconds_count{operation="query",outcome="error"}');
  expect(body).not.toContain(ws.workspaceId);
  expect((await fetch(endpoint + '/')).status).toBe(404);
}, 180_000);
