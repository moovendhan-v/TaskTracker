#!/usr/bin/env node
// Latency per API operation (p50 / p90 / p95 / p99), against a budget, for a local, disposable
// TaskFlow stack with synthetic data. NEVER point it at production: it signs in and writes tasks.
//
//   LOAD_PASSWORD=... node scripts/perf/latency.mjs --base http://127.0.0.1:3100 \
//     --origin http://127.0.0.1:3100 --user avery@example.com --runs 200 --concurrency 1,10 --budget 100
//
// Options:
//   --base         URL of the API (or the web container's /api proxy), default http://127.0.0.1:3100
//   --origin       Origin header for sign-in (an allowed origin), default the base URL
//   --user         account to sign in as (needs edit rights in its first workspace)
//   --runs         timed calls per operation and concurrency level, default 200 (after 10 warm-up calls)
//   --concurrency  comma-separated levels, default 1,10 (each level: that many calls in flight at once)
//   --budget       p95 target in ms; operations over it are flagged, default 100
//   --only         comma-separated operation names to run
//   --cold         before each timed read, edit a task (untimed), so cached reads miss the cache, as they
//                  do in a busy workspace where every change drops the workspace's cached task reads
//   --out          write the JSON report here too
//
// Each operation is timed from request to parsed response, so the numbers include the HTTP and JSON
// work but (on localhost) almost no network. Reads are the shapes the web app sends.
import { writeFileSync } from 'node:fs';

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, arg, i, all) => {
  if (arg.startsWith('--')) pairs.push([arg.slice(2), all[i + 1]?.startsWith('--') ? 'true' : all[i + 1]]);
  return pairs;
}, []));
const base = args.base ?? 'http://127.0.0.1:3100';
const origin = args.origin ?? base;
const user = args.user ?? 'avery@example.com';
const password = process.env.LOAD_PASSWORD ?? '';
const runs = Number(args.runs ?? 200);
const levels = (args.concurrency ?? '1,10').split(',').map(Number);
const budget = Number(args.budget ?? 100);
const only = args.only ? new Set(args.only.split(',')) : null;
if (!password) {
  console.error('Set LOAD_PASSWORD. See the header of this file.');
  process.exit(2);
}

const signIn = await fetch(`${base}/api/auth/sign-in/email`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: origin, 'x-captcha-response': args.captcha ?? 'XXXX.DUMMY.TOKEN.XXXX' },
  body: JSON.stringify({ email: user, password }),
});
if (!signIn.ok) throw new Error(`Sign-in failed: ${signIn.status} ${await signIn.text()}`);
const cookie = signIn.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');

async function gql(query, variables) {
  const response = await fetch(`${base}/api/graphql`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: cookie }, body: JSON.stringify({ query, variables }) });
  const body = await response.json();
  if (body.errors?.length) throw new Error(`${body.errors[0].extensions?.code ?? ''} ${body.errors[0].message}`.trim());
  return body.data;
}

const TASK = 'id title priority position number status { id name category } assigneeIds dueDate';
const SEARCH = `query($w: ID!, $l: ID, $s: ID, $q: ResourceQueryInput!) { searchTasks(workspaceId: $w, listId: $l, spaceId: $s, query: $q) { total items { ${TASK} } } }`;
const pick = (items) => items[Math.floor(Math.random() * items.length)];

const { workspaces } = await gql('{ workspaces { id name } }');
const w = args.workspace ?? workspaces[0].id;
const { lists } = await gql('query($w: ID!) { lists(workspaceId: $w) { id spaceId } }', { w });
const list = lists[0];
const page = await gql(SEARCH, { w, l: list.id, q: { page: 1, pageSize: 100, sort: [{ field: 'position', direction: 'asc' }] } });
const taskIds = page.searchTasks.items.map((t) => t.id);
const { statuses } = await gql('query($w: ID!, $s: ID!) { statuses(workspaceId: $w, spaceId: $s) { id } }', { w, s: list.spaceId });
const { members } = await gql('query($w: ID!) { members(workspaceId: $w) { userId } }', { w });
const channels = (await gql('query($w: ID!) { chatChannels(workspaceId: $w) { id } }', { w }).catch(() => ({ chatChannels: [] }))).chatChannels;

const UPDATE = 'mutation($w: ID!, $t: ID!, $input: UpdateTaskInput!) { updateTask(workspaceId: $w, taskId: $t, input: $input) { id priority } }';
const operations = {
  // Reads
  me: () => gql('{ me { id name } }'),
  workspaces: () => gql('{ workspaces { id name } }'),
  lists: () => gql('query($w: ID!) { lists(workspaceId: $w) { id spaceId name } }', { w }),
  members: () => gql('query($w: ID!) { members(workspaceId: $w) { userId name } }', { w }),
  statuses: () => gql('query($w: ID!, $s: ID!) { statuses(workspaceId: $w, spaceId: $s) { id name } }', { w, s: list.spaceId }),
  task_detail: () => gql(`query($w: ID!, $t: ID!) { task(workspaceId: $w, taskId: $t) { ${TASK} description } }`, { w, t: pick(taskIds) }),
  subtasks: () => gql('query($w: ID!, $t: ID!) { subtasks(workspaceId: $w, taskId: $t) { id } }', { w, t: pick(taskIds) }),
  comments: () => gql('query($w: ID!, $t: ID!) { comments(workspaceId: $w, taskId: $t) { id body } }', { w, t: pick(taskIds) }),
  list_first_page: () => gql(SEARCH, { w, l: list.id, q: { page: 1, pageSize: 50, sort: [{ field: 'position', direction: 'asc' }] } }),
  list_window: () => gql(`query($w: ID!, $l: ID!, $q: ResourceQueryInput!) { taskWindow(workspaceId: $w, listId: $l, query: $q) { hasMore items { ${TASK} } } }`, { w, l: list.id, q: { pageSize: 50, sort: [{ field: 'position', direction: 'asc' }] } }),
  filtered: () => gql(SEARCH, { w, s: list.spaceId, q: { page: 1, pageSize: 50, where: 'priority[in]=urgent,high' } }),
  my_tasks: () => gql(SEARCH, { w, q: { page: 1, pageSize: 50, filter: { and: [{ field: 'assigneeId', op: 'eq', value: '@me' }, { field: 'statusCategory', op: 'nin', values: ['done', 'cancelled'] }] } } }),
  // Broad: each term is in about 10% of the synthetic titles (they reuse ten phrases), so thousands match.
  text_search: () => gql(SEARCH, { w, q: { page: 1, pageSize: 20, search: pick(['billing', 'onboarding', 'export', 'mobile']) } }),
  // Selective, like most real searches: a task number, or most of one task's title.
  text_search_selective: () => gql(SEARCH, { w, q: { page: 1, pageSize: 20, search: pick(page.searchTasks.items).title.slice(0, 24) } }),
  notifications: () => gql('query($w: ID!) { notifications(workspaceId: $w, pageSize: 30) { items { id } } }', { w }),
  ...(channels[0] ? { chat_messages: () => gql('query($w: ID!, $c: ID!) { chatMessages(workspaceId: $w, channelId: $c) { items { id } } }', { w, c: channels[0].id }) } : {}),
  // Writes
  create_task: () => gql('mutation($w: ID!, $l: ID!, $input: CreateTaskInput!) { createTask(workspaceId: $w, listId: $l, input: $input) { id number } }', { w, l: list.id, input: { title: 'Latency test task' } }),
  update_task: () => gql(UPDATE, { w, t: pick(taskIds), input: { priority: pick(['urgent', 'high', 'normal', 'low']) } }),
  change_status: () => gql(UPDATE, { w, t: pick(taskIds), input: { statusId: pick(statuses).id } }),
  assign: () => gql(UPDATE, { w, t: pick(taskIds), input: { assigneeIds: [pick(members).userId] } }),
  comment: () => gql('mutation($w: ID!, $t: ID!) { createComment(workspaceId: $w, taskId: $t, input: { body: "Latency test" }) { id } }', { w, t: pick(taskIds) }),
};

function percentiles(samples) {
  samples.sort((a, b) => a - b);
  const at = (p) => Math.round(samples[Math.min(samples.length - 1, Math.ceil(samples.length * p) - 1)] * 10) / 10;
  return { p50: at(0.5), p90: at(0.9), p95: at(0.95), p99: at(0.99), max: Math.round(samples.at(-1) * 10) / 10 };
}

const cold = args.cold === 'true';
const bust = () => gql(UPDATE, { w, t: pick(taskIds), input: { priority: pick(['urgent', 'high', 'normal', 'low']) } });
const WRITES = new Set(['create_task', 'update_task', 'change_status', 'assign', 'comment']);

async function measure(run, concurrency, name) {
  for (let i = 0; i < 10; i++) await run();
  const samples = [];
  let next = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < runs) {
      next++;
      if (cold && !WRITES.has(name)) await bust();
      const started = performance.now();
      await run();
      samples.push(performance.now() - started);
    }
  }));
  return percentiles(samples);
}

const report = { base, runs, budgetMs: budget, cold, levels: {} };
for (const concurrency of levels) {
  const results = {};
  for (const [name, run] of Object.entries(operations)) {
    if (only && !only.has(name)) continue;
    try {
      results[name] = await measure(run, concurrency, name);
    } catch (error) {
      results[name] = { error: String(error.message).slice(0, 120) };
    }
  }
  report.levels[concurrency] = results;
  console.error(`\nconcurrency ${concurrency}${' '.repeat(10)}p50     p90     p95     p99     max`);
  for (const [name, r] of Object.entries(results)) {
    if (r.error) console.error(`  ${name.padEnd(18)} error: ${r.error}`);
    else console.error(`  ${name.padEnd(18)} ${[r.p50, r.p90, r.p95, r.p99, r.max].map((v) => String(v).padStart(7)).join(' ')}${r.p95 > budget ? '   over budget' : ''}`);
  }
}
if (args.out) writeFileSync(args.out, `${JSON.stringify(report, null, 2)}\n`);
