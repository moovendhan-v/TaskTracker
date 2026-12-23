#!/usr/bin/env node
// Repeatable load profile for a local, disposable TaskFlow stack with synthetic data.
// NEVER point it at production: it signs in real accounts and writes tasks.
//
//   LOAD_PASSWORD=... node scripts/perf/load.mjs \
//     --base http://127.0.0.1:8080 --users avery@example.com,sam@example.com \
//     --stages 10,50,100 --duration 60 --mix mixed --out perf-results.json
//
// Options (all optional except --users and LOAD_PASSWORD):
//   --base       URL of the web container (its /api proxy), default http://127.0.0.1:8080
//   --origin     Origin header for sign-in (must be an allowed origin), default http://localhost:8080
//   --users      comma-separated accounts; virtual users share their sessions round robin
//   --stages     concurrent virtual users per stage, default 10,50
//   --duration   seconds per stage, default 30
//   --mix        read (reads only), mixed (reads, edits and bulk edits) or write (writes only:
//                creates, edits, status changes, assignments, comments, time and bulk edits) or bulk
//                (the 10-task bulk edit as one updateTasks request and as ten updateTask calls), default mixed
//   --captcha    CAPTCHA token for sign-in, default Cloudflare's test token (pairs with the test secret)
//   --out        write the JSON report here as well as to stdout
//
// Each virtual user waits for its request before sending the next (closed model). The report
// gives successful requests per second and p50/p95/p99 latency per scenario and per stage.
import { writeFileSync } from 'node:fs';

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, arg, i, all) => {
  if (arg.startsWith('--')) pairs.push([arg.slice(2), all[i + 1]?.startsWith('--') ? 'true' : all[i + 1]]);
  return pairs;
}, []));
const base = args.base ?? 'http://127.0.0.1:8080';
const origin = args.origin ?? 'http://localhost:8080';
const users = (args.users ?? '').split(',').filter(Boolean);
const password = process.env.LOAD_PASSWORD ?? '';
const stages = (args.stages ?? '10,50').split(',').map(Number);
const duration = Number(args.duration ?? 30) * 1000;
const mix = args.mix ?? 'mixed';
const captcha = args.captcha ?? 'XXXX.DUMMY.TOKEN.XXXX';
if (!users.length || !password) {
  console.error('Set --users and LOAD_PASSWORD. See the header of this file.');
  process.exit(2);
}

// ── sessions ──

async function signIn(email) {
  const response = await fetch(`${base}/api/auth/sign-in/email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin, 'x-captcha-response': captcha },
    body: JSON.stringify({ email, password }),
  });
  if (!response.ok) throw new Error(`Sign-in for ${email} failed: ${response.status} ${await response.text()}`);
  const cookie = response.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  return { email, cookie };
}

async function gql(session, query, variables) {
  const response = await fetch(`${base}/api/graphql`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: session.cookie },
    body: JSON.stringify({ query, variables }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.errors?.length) {
    throw new Error(`${response.status} ${body.errors?.[0]?.extensions?.code ?? ''} ${body.errors?.[0]?.message ?? ''}`.trim());
  }
  return body.data;
}

// ── operations (the same shapes the web app sends) ──

const TASK = 'id title priority position number status { id name category } assigneeIds dueDate';
const SEARCH = `query($w: ID!, $l: ID, $s: ID, $q: ResourceQueryInput!) { searchTasks(workspaceId: $w, listId: $l, spaceId: $s, query: $q) { total items { ${TASK} } } }`;
const WINDOW = `query($w: ID!, $l: ID!, $q: ResourceQueryInput!, $id: ID, $p: Float) { taskWindow(workspaceId: $w, listId: $l, query: $q, afterId: $id, afterPosition: $p) { hasMore items { ${TASK} } } }`;
const DETAIL = `query($w: ID!, $t: ID!) { task(workspaceId: $w, taskId: $t) { ${TASK} description } }`;
const UPDATE = 'mutation($w: ID!, $t: ID!, $input: UpdateTaskInput!) { updateTask(workspaceId: $w, taskId: $t, input: $input) { id priority } }';
const CREATE = `mutation($w: ID!, $l: ID!, $input: CreateTaskInput!) { createTask(workspaceId: $w, listId: $l, input: $input) { ${TASK} } }`;
const BULK = 'mutation($w: ID!, $ids: [ID!]!, $input: BulkUpdateTasksInput!) { updateTasks(workspaceId: $w, taskIds: $ids, input: $input) { updatedIds failed { taskId } } }';
const COMMENT = 'mutation($w: ID!, $t: ID!, $input: CommentInput!) { createComment(workspaceId: $w, taskId: $t, input: $input) { id } }';
const LOG_TIME = 'mutation($w: ID!, $input: LogTimeInput!) { logTime(workspaceId: $w, input: $input) { id } }';
const ORDER = [{ field: 'position', direction: 'asc' }];
const PRIORITIES = ['urgent', 'high', 'normal', 'low', 'none'];

const pick = (items) => items[Math.floor(Math.random() * items.length)];

function scenarios(ctx) {
  const list = () => pick(ctx.lists);
  const task = () => pick(ctx.taskIds);
  const read = {
    first_page: (s) => gql(s, SEARCH, { w: ctx.workspaceId, l: list().id, q: { page: 1, pageSize: 50, sort: ORDER } }),
    deep_page: (s) => {
      const l = list();
      return gql(s, SEARCH, { w: ctx.workspaceId, l: l.id, q: { page: 2 + Math.floor(Math.random() * Math.max(1, l.pages - 1)), pageSize: 50, sort: ORDER } });
    },
    cursor_walk: async (s) => {
      const l = list();
      let after = {};
      for (let step = 0; step < 3; step++) {
        const { taskWindow } = await gql(s, WINDOW, { w: ctx.workspaceId, l: l.id, q: { pageSize: 50, sort: ORDER }, ...after });
        const last = taskWindow.items.at(-1);
        if (!taskWindow.hasMore || !last) break;
        after = { id: last.id, p: last.position };
      }
    },
    filtered: (s) => gql(s, SEARCH, { w: ctx.workspaceId, s: pick(ctx.spaces), q: { page: 1, pageSize: 50, where: 'priority[in]=urgent,high' } }),
    text_search: (s) => gql(s, SEARCH, { w: ctx.workspaceId, q: { page: 1, pageSize: 20, search: pick(['billing', 'onboarding', 'sign-in', 'export', 'mobile']) } }),
    my_tasks: (s) => gql(s, SEARCH, {
      w: ctx.workspaceId,
      q: { page: 1, pageSize: 50, filter: { and: [{ field: 'assigneeId', op: 'eq', value: '@me' }, { field: 'statusCategory', op: 'nin', values: ['done', 'cancelled'] }] } },
    }),
    detail: (s) => gql(s, DETAIL, { w: ctx.workspaceId, t: task() }),
  };
  const write = {
    update: (s) => gql(s, UPDATE, { w: ctx.workspaceId, t: task(), input: { priority: pick(PRIORITIES) } }),
    // The bulk bar: one updateTasks request for the selected tasks.
    bulk_update_10: (s) => gql(s, BULK, { w: ctx.workspaceId, ids: Array.from({ length: 10 }, task), input: { priority: pick(PRIORITIES) } }),
    // How the bulk bar worked before updateTasks: one updateTask per task, one after another.
    bulk_update_10_one_by_one: async (s) => {
      const priority = pick(PRIORITIES);
      for (let i = 0; i < 10; i++) await gql(s, UPDATE, { w: ctx.workspaceId, t: task(), input: { priority } });
    },
  };
  Object.assign(write, {
    create: (s) => {
      const l = list();
      return gql(s, CREATE, { w: ctx.workspaceId, l: l.id, input: { title: `Load test ${Date.now() % 100000}`, priority: pick(PRIORITIES) } });
    },
    change_status: (s) => {
      const t = pick(ctx.tasks);
      return gql(s, UPDATE, { w: ctx.workspaceId, t: t.id, input: { statusId: pick(ctx.statusesBySpace.get(t.spaceId)) } });
    },
    assign: (s) => gql(s, UPDATE, { w: ctx.workspaceId, t: task(), input: { assigneeIds: [pick(ctx.memberIds)] } }),
    comment: (s) => gql(s, COMMENT, { w: ctx.workspaceId, t: task(), input: { body: 'Checked this during the load test.' } }),
    log_time: (s) => {
      const end = Date.now() - Math.floor(Math.random() * 7 * 86_400_000);
      return gql(s, LOG_TIME, { w: ctx.workspaceId, input: { taskId: task(), startedAt: new Date(end - 1_800_000).toISOString(), endedAt: new Date(end).toISOString() } });
    },
  });
  const weights = mix === 'bulk'
    ? { bulk_update_10: 1, bulk_update_10_one_by_one: 1 }
    : mix === 'write'
    ? { create: 25, update: 20, change_status: 15, assign: 10, comment: 15, log_time: 10, bulk_update_10: 5 }
    : { first_page: 25, deep_page: 10, cursor_walk: 10, filtered: 10, text_search: 10, my_tasks: 10, detail: 15 };
  if (mix === 'mixed') Object.assign(weights, { update: 8, bulk_update_10: 2 });
  const all = { ...read, ...write };
  const bag = Object.entries(weights).flatMap(([name, weight]) => Array(weight).fill(name));
  return () => {
    const name = pick(bag);
    return [name, all[name]];
  };
}

// ── run ──

function summarize(samples, failures, seconds) {
  samples.sort((a, b) => a - b);
  const at = (p) => Math.round((samples[Math.min(samples.length - 1, Math.ceil(samples.length * p) - 1)] ?? 0) * 10) / 10;
  return { ok: samples.length, failed: failures, rps: Math.round((samples.length / seconds) * 10) / 10, p50: at(0.5), p95: at(0.95), p99: at(0.99) };
}

async function stage(concurrency, sessions, next) {
  const byScenario = new Map();
  const errors = new Map();
  const deadline = performance.now() + duration;
  const started = performance.now();
  await Promise.all(Array.from({ length: concurrency }, async (_, worker) => {
    const session = sessions[worker % sessions.length];
    while (performance.now() < deadline) {
      const [name, run] = next();
      const entry = byScenario.get(name) ?? { samples: [], failures: 0 };
      byScenario.set(name, entry);
      const began = performance.now();
      try {
        await run(session);
        entry.samples.push(performance.now() - began);
      } catch (error) {
        entry.failures++;
        const key = `${name}: ${String(error.message).slice(0, 120)}`;
        errors.set(key, (errors.get(key) ?? 0) + 1);
      }
    }
  }));
  const seconds = (performance.now() - started) / 1000;
  const scenarios = Object.fromEntries([...byScenario].sort().map(([name, { samples, failures }]) => [name, summarize(samples, failures, seconds)]));
  const all = [...byScenario.values()];
  const total = summarize(all.flatMap((e) => e.samples), all.reduce((n, e) => n + e.failures, 0), seconds);
  return { concurrency, seconds: Math.round(seconds), total, scenarios, errors: Object.fromEntries(errors) };
}

const sessions = [];
for (const email of users) sessions.push(await signIn(email));
const [first] = sessions;
const { workspaces } = await gql(first, '{ workspaces { id name } }');
const workspaceId = args.workspace ?? workspaces[0].id;
const { lists } = await gql(first, 'query($w: ID!) { lists(workspaceId: $w) { id spaceId } }', { w: workspaceId });
const ctx = { workspaceId, lists: [], spaces: [...new Set(lists.map((l) => l.spaceId))], taskIds: [], tasks: [], statusesBySpace: new Map(), memberIds: [] };
for (const l of lists) {
  const { searchTasks } = await gql(first, SEARCH, { w: workspaceId, l: l.id, q: { page: 1, pageSize: 100, sort: ORDER } });
  ctx.lists.push({ id: l.id, pages: Math.ceil(searchTasks.total / 50) });
  ctx.taskIds.push(...searchTasks.items.map((t) => t.id));
  ctx.tasks.push(...searchTasks.items.map((t) => ({ id: t.id, spaceId: l.spaceId })));
}
if (mix === 'write') {
  for (const spaceId of ctx.spaces) {
    const { statuses } = await gql(first, 'query($w: ID!, $s: ID!) { statuses(workspaceId: $w, spaceId: $s) { id } }', { w: workspaceId, s: spaceId });
    ctx.statusesBySpace.set(spaceId, statuses.map((status) => status.id));
  }
  ctx.memberIds = (await gql(first, 'query($w: ID!) { members(workspaceId: $w) { userId } }', { w: workspaceId })).members.map((m) => m.userId);
}
const next = scenarios(ctx);
const report = { base, mix, users: users.length, lists: ctx.lists.length, startedAt: new Date().toISOString(), stages: [] };
for (const concurrency of stages) {
  const result = await stage(concurrency, sessions, next);
  report.stages.push(result);
  console.error(`stage ${concurrency}: ${result.total.rps} req/s, p95 ${result.total.p95} ms, ${result.total.failed} failed`);
}
const json = JSON.stringify(report, null, 2);
if (args.out) writeFileSync(args.out, `${json}\n`);
console.log(json);
