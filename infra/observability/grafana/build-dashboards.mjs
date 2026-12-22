#!/usr/bin/env node
// Generates the provisioned Grafana dashboards in ./dashboards from the definitions below.
// Edit this file, then run `node infra/observability/grafana/build-dashboards.mjs` and commit both.
// CI runs it with --check and fails when the JSON is out of date.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), 'dashboards');
const PROM = { type: 'prometheus', uid: 'prometheus' };
const LOKI = { type: 'loki', uid: 'loki' };
const API = 'job="taskflow-api"';
const RATE = '$__rate_interval';

// ── panel helpers ────────────────────────────────────────────────────────────────────────────────

const target = (expr, legend = '', extra = {}) => ({ datasource: PROM, expr, legendFormat: legend, refId: '', ...extra });

function timeseries(title, targets, { unit = 'short', w = 12, h = 8, description, stack = false, min, max, thresholds, datasource = PROM } = {}) {
  return {
    type: 'timeseries', title, description, datasource, gridPos: { w, h },
    targets: [].concat(targets),
    fieldConfig: {
      defaults: {
        unit, min, max,
        custom: { lineWidth: 1, fillOpacity: stack ? 30 : 10, showPoints: 'never', spanNulls: true, stacking: { mode: stack ? 'normal' : 'none' } },
        ...(thresholds ? { thresholds: { mode: 'absolute', steps: thresholds }, custom: { thresholdsStyle: { mode: 'line' }, lineWidth: 1, fillOpacity: 10, showPoints: 'never', spanNulls: true } } : {}),
      },
      overrides: [],
    },
    options: { legend: { displayMode: 'table', placement: 'bottom', calcs: ['mean', 'max', 'lastNotNull'] }, tooltip: { mode: 'multi', sort: 'desc' } },
  };
}

function stat(title, expr, { unit = 'short', w = 4, h = 4, steps, decimals, description, legend = '' } = {}) {
  return {
    type: 'stat', title, description, datasource: PROM, gridPos: { w, h },
    targets: [target(expr, legend, { instant: true })],
    fieldConfig: { defaults: { unit, decimals, thresholds: { mode: 'absolute', steps: steps ?? [{ color: 'green', value: null }] } }, overrides: [] },
    options: { reduceOptions: { calcs: ['lastNotNull'] }, colorMode: 'value', graphMode: 'area', textMode: 'auto' },
  };
}

function table(title, expr, { unit = 'short', w = 12, h = 9, label = 'Value', description } = {}) {
  return {
    type: 'table', title, description, datasource: PROM, gridPos: { w, h },
    targets: [target(expr, '', { instant: true, format: 'table' })],
    fieldConfig: { defaults: { unit }, overrides: [] },
    options: { showHeader: true, sortBy: [{ displayName: label, desc: true }] },
    transformations: [
      { id: 'organize', options: { excludeByName: { Time: true, __name__: true, job: true, instance: true, stack: true }, renameByName: { Value: label } } },
    ],
  };
}

function logs(title, expr, { w = 24, h = 10, description } = {}) {
  return {
    type: 'logs', title, description, datasource: LOKI, gridPos: { w, h },
    targets: [{ datasource: LOKI, expr, refId: 'A' }],
    options: { showTime: true, wrapLogMessage: true, sortOrder: 'Descending', enableLogDetails: true },
  };
}

const row = (title) => ({ type: 'row', title, collapsed: false, gridPos: { w: 24, h: 1 }, panels: [] });

const ok = [{ color: 'green', value: null }];
const traffic = (warn, crit) => [{ color: 'green', value: null }, { color: 'orange', value: warn }, { color: 'red', value: crit }];
const inverse = (warn, crit) => [{ color: 'red', value: null }, { color: 'orange', value: crit }, { color: 'green', value: warn }];

const quantiles = (metric, selector, by = '') =>
  [0.5, 0.95, 0.99].map((q) => target(
    `histogram_quantile(${q}, sum by (le${by ? `, ${by}` : ''}) (rate(${metric}_bucket{${selector}}[${RATE}])))`,
    `p${q * 100}${by ? ` {{${by}}}` : ''}`,
  ));

const p95By = (metric, selector, by) =>
  target(`histogram_quantile(0.95, sum by (le, ${by}) (rate(${metric}_bucket{${selector}}[${RATE}])))`, `{{${by}}}`);

// Places panels left to right in rows of 24 columns.
function layout(panels) {
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  return panels.map((panel, index) => {
    const { w, h } = panel.gridPos;
    if (panel.type === 'row' || x + w > 24) {
      y += rowHeight;
      x = 0;
      rowHeight = 0;
    }
    const placed = { ...panel, id: index + 1, gridPos: { x, y, w, h } };
    placed.targets?.forEach((t, i) => { t.refId = String.fromCharCode(65 + i); });
    x += w;
    rowHeight = Math.max(rowHeight, h);
    if (panel.type === 'row') { y += h; x = 0; rowHeight = 0; }
    return placed;
  });
}

function dashboard(uid, title, description, panels, templating = []) {
  return {
    uid, title, description, tags: ['taskflow'], editable: false, graphTooltip: 1, schemaVersion: 41,
    refresh: '30s', time: { from: 'now-1h', to: 'now' }, timezone: 'browser',
    links: [{ type: 'dashboards', tags: ['taskflow'], asDropdown: true, title: 'TaskFlow dashboards', includeVars: false, keepTime: true }],
    templating: { list: templating },
    annotations: { list: [] },
    panels: layout(panels),
  };
}

const variable = (name, label, query, { multi = true, all = true } = {}) => ({
  name, label, type: 'query', datasource: PROM, query: { query, refId: name }, definition: query,
  refresh: 2, includeAll: all, multi, allValue: '.*', current: { text: 'All', value: '$__all' }, sort: 1,
});

// ── 1. Application overview ──────────────────────────────────────────────────────────────────────

const serverErrors = `((sum(rate(taskflow_http_request_duration_seconds_count{status_class="5xx"}[${RATE}])) or vector(0)) + (sum(rate(taskflow_graphql_errors_total{code=~"INTERNAL_SERVER_ERROR|other"}[${RATE}])) or vector(0)))`;
const allRequests = `sum(rate(taskflow_http_request_duration_seconds_count{route!="health"}[${RATE}]))`;

const overview = dashboard('taskflow-overview', 'TaskFlow · Application overview', 'Traffic, errors, latency and Node.js runtime health of the API.', [
  stat('API', `up{${API}}`, { steps: inverse(1, 0.5), description: '1 when Prometheus can scrape the API.', w: 3 }),
  stat('Uptime', `time() - max(process_start_time_seconds{${API}})`, { unit: 's', w: 3 }),
  stat('Requests / s', allRequests, { unit: 'reqps', w: 4, decimals: 1 }),
  stat('Active requests', `sum(taskflow_http_requests_in_flight{route!="health"})`, { w: 3 }),
  stat('Server error rate', `${serverErrors} / ${allRequests}`, { unit: 'percentunit', steps: traffic(0.01, 0.05), w: 4, description: 'HTTP 5xx and GraphQL internal errors (which return HTTP 200).' }),
  stat('p95 GraphQL', `histogram_quantile(0.95, sum by (le) (rate(taskflow_http_request_duration_seconds_bucket{route="graphql"}[${RATE}])))`, { unit: 's', steps: traffic(0.5, 1), w: 4 }),
  stat('Heap used', `sum(nodejs_heap_size_used_bytes{${API}})`, { unit: 'bytes', w: 3 }),

  row('Traffic and errors'),
  timeseries('Requests per second by route', target(`sum by (route) (rate(taskflow_http_request_duration_seconds_count[${RATE}]))`, '{{route}}'), { unit: 'reqps' }),
  timeseries('Responses by status class', target(`sum by (status_class) (rate(taskflow_http_request_duration_seconds_count{route!="health"}[${RATE}]))`, '{{status_class}}'), { unit: 'reqps', stack: true }),
  timeseries('Success and error ratio', [
    target(`1 - (${serverErrors} / ${allRequests})`, 'success'),
    target(`${serverErrors} / ${allRequests}`, 'server errors'),
    target(`(sum(rate(taskflow_http_request_duration_seconds_count{status_class="4xx"}[${RATE}])) or vector(0)) / ${allRequests}`, 'client errors (4xx)'),
  ], { unit: 'percentunit', min: 0, max: 1 }),
  timeseries('Active requests by route', target(`sum by (route) (taskflow_http_requests_in_flight)`, '{{route}}')),

  row('Latency'),
  timeseries('GraphQL latency (p50, p95, p99)', quantiles('taskflow_http_request_duration_seconds', 'route="graphql"'), { unit: 's' }),
  timeseries('p95 latency by route', p95By('taskflow_http_request_duration_seconds', 'route!="health"', 'route'), { unit: 's' }),

  row('Runtime'),
  timeseries('CPU (cores)', target(`rate(process_cpu_seconds_total{${API}}[${RATE}])`, 'API process'), { unit: 'short', description: 'JavaScript runs on one core, so sustained values near 1 mean saturation.' }),
  timeseries('Memory', [
    target(`process_resident_memory_bytes{${API}}`, 'resident'),
    target(`nodejs_heap_size_total_bytes{${API}}`, 'heap total'),
    target(`nodejs_heap_size_used_bytes{${API}}`, 'heap used'),
    target(`nodejs_external_memory_bytes{${API}}`, 'external'),
  ], { unit: 'bytes' }),
  timeseries('Event loop lag', [
    target(`nodejs_eventloop_lag_p50_seconds{${API}}`, 'p50'),
    target(`nodejs_eventloop_lag_p99_seconds{${API}}`, 'p99'),
    target(`nodejs_eventloop_lag_max_seconds{${API}}`, 'max'),
  ], { unit: 's' }),
  timeseries('Garbage collection time per second', target(`sum by (kind) (rate(nodejs_gc_duration_seconds_sum{${API}}[${RATE}]))`, '{{kind}}'), { unit: 's', stack: true }),
  timeseries('Heap by space', target(`nodejs_heap_space_size_used_bytes{${API}}`, '{{space}}'), { unit: 'bytes', stack: true }),
  timeseries('Handles and requests in libuv', [
    target(`nodejs_active_handles_total{${API}}`, 'handles'),
    target(`nodejs_active_requests_total{${API}}`, 'requests'),
  ]),
]);

// ── 2. GraphQL performance ───────────────────────────────────────────────────────────────────────

const gql = 'field=~"$field", operation=~"$operation"';
const graphql = dashboard('taskflow-graphql', 'TaskFlow · GraphQL performance', 'Per root field latency, errors (including HTTP 200 errors), payload sizes and database queries per operation.', [
  stat('Operations / s', `sum(rate(taskflow_graphql_duration_seconds_count{${gql}}[${RATE}]))`, { unit: 'reqps', w: 6, decimals: 1 }),
  stat('Error ratio', `sum(rate(taskflow_graphql_errors_total{${gql}}[${RATE}])) / sum(rate(taskflow_graphql_duration_seconds_count{${gql}}[${RATE}]))`, { unit: 'percentunit', w: 6, steps: traffic(0.02, 0.1), description: 'All GraphQL errors, including expected ones such as validation and not found.' }),
  stat('p95', `histogram_quantile(0.95, sum by (le) (rate(taskflow_graphql_duration_seconds_bucket{${gql}}[${RATE}])))`, { unit: 's', w: 6, steps: traffic(0.5, 1) }),
  stat('Slower than 1 s', `sum(rate(taskflow_graphql_duration_seconds_count{${gql}}[${RATE}])) - sum(rate(taskflow_graphql_duration_seconds_bucket{${gql}, le="1"}[${RATE}]))`, { unit: 'reqps', w: 6, steps: traffic(0.01, 0.1) }),

  row('Throughput and latency'),
  timeseries('Throughput by operation type', target(`sum by (operation) (rate(taskflow_graphql_duration_seconds_count{${gql}}[${RATE}]))`, '{{operation}}'), { unit: 'reqps', stack: true }),
  timeseries('Query and mutation p95', p95By('taskflow_graphql_duration_seconds', gql, 'operation'), { unit: 's' }),
  timeseries('p95 by root field (top 10)', target(`topk(10, histogram_quantile(0.95, sum by (le, field) (rate(taskflow_graphql_duration_seconds_bucket{${gql}}[${RATE}]))))`, '{{field}}'), { unit: 's' }),
  timeseries('Busiest root fields (top 10)', target(`topk(10, sum by (field) (rate(taskflow_graphql_duration_seconds_count{${gql}}[${RATE}])))`, '{{field}}'), { unit: 'reqps' }),
  table('Slowest operations in range (p95)', `topk(15, histogram_quantile(0.95, sum by (le, operation, field) (rate(taskflow_graphql_duration_seconds_bucket{${gql}}[$__range]))))`, { unit: 's', label: 'p95' }),
  table('Slow operations in range (count over 1 s)', `topk(15, sum by (operation, field) (increase(taskflow_graphql_duration_seconds_count{${gql}}[$__range])) - sum by (operation, field) (increase(taskflow_graphql_duration_seconds_bucket{${gql}, le="1"}[$__range])) > 0)`, { label: 'over 1 s' }),

  row('Errors'),
  timeseries('Errors by code', target(`sum by (code) (rate(taskflow_graphql_errors_total{${gql}}[${RATE}]))`, '{{code}}'), { unit: 'reqps', stack: true, description: 'Counted from the GraphQL response, so errors returned with HTTP 200 are included.' }),
  timeseries('Errors by root field (top 10)', target(`topk(10, sum by (field) (rate(taskflow_graphql_errors_total{${gql}}[${RATE}])))`, '{{field}}'), { unit: 'reqps' }),

  row('Payload and database work'),
  timeseries('GraphQL response size', [
    target(`histogram_quantile(0.5, sum by (le) (rate(taskflow_http_response_size_bytes_bucket{route="graphql"}[${RATE}])))`, 'p50'),
    target(`histogram_quantile(0.95, sum by (le) (rate(taskflow_http_response_size_bytes_bucket{route="graphql"}[${RATE}])))`, 'p95'),
    target(`sum(rate(taskflow_http_response_size_bytes_sum{route="graphql"}[${RATE}])) / sum(rate(taskflow_http_response_size_bytes_count{route="graphql"}[${RATE}]))`, 'mean'),
  ], { unit: 'bytes' }),
  timeseries('Database queries per operation (mean, top 10)', target(`topk(10, sum by (field) (rate(taskflow_graphql_db_queries_sum{${gql}}[${RATE}])) / sum by (field) (rate(taskflow_graphql_db_queries_count{${gql}}[${RATE}])))`, '{{field}}'), { description: 'A field whose count grows with the size of its result is a likely N+1.' }),
  timeseries('Database queries per operation (p95, top 10)', target(`topk(10, histogram_quantile(0.95, sum by (le, field) (rate(taskflow_graphql_db_queries_bucket{${gql}}[${RATE}]))))`, '{{field}}')),
  timeseries('Database query time (TypeORM)', quantiles('taskflow_db_query_duration_seconds', API), { unit: 's' }),
], [
  variable('operation', 'Type', 'label_values(taskflow_graphql_duration_seconds_count, operation)'),
  variable('field', 'Root field', 'label_values(taskflow_graphql_duration_seconds_count{operation=~"$operation"}, field)'),
]);

// ── 3. PostgreSQL ────────────────────────────────────────────────────────────────────────────────

const db = 'datname="$db"';
const postgres = dashboard('taskflow-postgres', 'TaskFlow · PostgreSQL performance', 'Connections, pool saturation, throughput, locks, cache, scans, statements, size and vacuum. Statement statistics come from pg_stat_statements (query ids only, never text).', [
  stat('PostgreSQL', 'pg_up', { steps: inverse(1, 0.5), w: 3 }),
  stat('Connections used', `sum(pg_stat_activity_count) / max(pg_settings_max_connections)`, { unit: 'percentunit', steps: traffic(0.6, 0.8), w: 4 }),
  stat('Cache hit ratio', `sum(rate(pg_stat_database_blks_hit{${db}}[${RATE}])) / (sum(rate(pg_stat_database_blks_hit{${db}}[${RATE}])) + sum(rate(pg_stat_database_blks_read{${db}}[${RATE}])))`, { unit: 'percentunit', steps: inverse(0.99, 0.95), w: 4 }),
  stat('Transactions / s', `sum(rate(pg_stat_database_xact_commit{${db}}[${RATE}]) + rate(pg_stat_database_xact_rollback{${db}}[${RATE}]))`, { unit: 'short', w: 4, decimals: 1 }),
  stat('Database size', `sum(pg_database_size_bytes{${db}})`, { unit: 'bytes', w: 4 }),
  stat('Deadlocks (range)', `sum(increase(pg_stat_database_deadlocks{${db}}[$__range]))`, { steps: traffic(1, 5), w: 5 }),

  row('Connections'),
  timeseries('Server connections by state', target(`sum by (state) (pg_stat_activity_count{${db}})`, '{{state}}'), { stack: true }),
  timeseries('API pool: busy, idle, waiting', [
    target(`sum by (pool, state) (taskflow_db_pool_connections)`, '{{pool}} {{state}}'),
    target(`sum by (pool) (taskflow_db_pool_waiting)`, '{{pool}} waiting'),
  ]),
  timeseries('API pool saturation (busy / max)', target(`sum by (pool) (taskflow_db_pool_connections{state="busy"}) / sum by (pool) (taskflow_db_pool_max)`, '{{pool}}'), { unit: 'percentunit', min: 0, max: 1, thresholds: [{ color: 'green', value: null }, { color: 'red', value: 0.9 }] }),
  timeseries('Long-running transactions', [
    target('pg_long_running_transactions', 'running over 1 min'),
    target('(time() - pg_long_running_transactions_oldest_timestamp_seconds) and pg_long_running_transactions > 0', 'oldest age (s)'),
  ]),

  row('Throughput and query time'),
  timeseries('Commits and rollbacks', [
    target(`sum(rate(pg_stat_database_xact_commit{${db}}[${RATE}]))`, 'commit'),
    target(`sum(rate(pg_stat_database_xact_rollback{${db}}[${RATE}]))`, 'rollback'),
  ], { unit: 'ops' }),
  timeseries('Rows by operation', target(`sum by (op) (label_replace(rate({__name__=~"pg_stat_database_tup_(fetched|inserted|updated|deleted)", ${db}}[${RATE}]), "op", "$1", "__name__", "pg_stat_database_tup_(.*)"))`, '{{op}}'), { unit: 'rowsps' }),
  timeseries('Statement time by query id (top 10 total)', target(`topk(10, sum by (queryid) (rate(pg_stat_statements_seconds_total{${db}}[${RATE}])))`, '{{queryid}}'), { unit: 's', description: 'Time spent per second by each normalized statement. Look the id up in pg_stat_statements as an operator.' }),
  timeseries('Slowest statements by mean time (top 10)', target(`topk(10, sum by (queryid) (rate(pg_stat_statements_seconds_total{${db}}[5m])) / sum by (queryid) (rate(pg_stat_statements_calls_total{${db}}[5m]) > 0))`, '{{queryid}}'), { unit: 's' }),
  timeseries('Application query time (p50, p95, p99)', quantiles('taskflow_db_query_duration_seconds', API), { unit: 's' }),
  timeseries('Temporary files written', target(`sum(rate(pg_stat_database_temp_bytes{${db}}[${RATE}]))`, 'temp bytes'), { unit: 'Bps', description: 'Sorts and hashes that did not fit in work_mem.' }),

  row('Locks and cache'),
  timeseries('Locks by mode', target(`sum by (mode) (pg_locks_count{${db}})`, '{{mode}}'), { stack: true }),
  timeseries('Deadlocks and conflicts', [
    target(`sum(increase(pg_stat_database_deadlocks{${db}}[5m]))`, 'deadlocks'),
    target(`sum(increase(pg_stat_database_conflicts{${db}}[5m]))`, 'conflicts'),
  ]),
  timeseries('Buffer cache hit ratio', target(`sum(rate(pg_stat_database_blks_hit{${db}}[${RATE}])) / (sum(rate(pg_stat_database_blks_hit{${db}}[${RATE}])) + sum(rate(pg_stat_database_blks_read{${db}}[${RATE}])))`, 'hit ratio'), { unit: 'percentunit', max: 1 }),
  timeseries('Index block hit ratio by table (lowest 10)', target(`bottomk(10, sum by (relname) (rate(pg_statio_user_indexes_idx_blks_hit_total{${db}}[5m])) / (sum by (relname) (rate(pg_statio_user_indexes_idx_blks_hit_total{${db}}[5m])) + sum by (relname) (rate(pg_statio_user_indexes_idx_blks_read_total{${db}}[5m])) > 0))`, '{{relname}}'), { unit: 'percentunit' }),

  row('Scans and indexes'),
  timeseries('Sequential scans by table (top 10)', target(`topk(10, sum by (relname) (rate(pg_stat_user_tables_seq_scan{${db}}[${RATE}])))`, '{{relname}}'), { unit: 'ops' }),
  timeseries('Rows read by sequential scans (top 10)', target(`topk(10, sum by (relname) (rate(pg_stat_user_tables_seq_tup_read{${db}}[${RATE}])))`, '{{relname}}'), { unit: 'rowsps', description: 'Large values on big tables point to a missing index.' }),
  timeseries('Index scans by table (top 10)', target(`topk(10, sum by (relname) (rate(pg_stat_user_tables_idx_scan{${db}}[${RATE}])))`, '{{relname}}'), { unit: 'ops' }),
  table('Index use ratio by table (range)', `sum by (relname) (increase(pg_stat_user_tables_idx_scan{${db}}[$__range])) / (sum by (relname) (increase(pg_stat_user_tables_idx_scan{${db}}[$__range])) + sum by (relname) (increase(pg_stat_user_tables_seq_scan{${db}}[$__range])) > 0)`, { unit: 'percentunit', label: 'index scans' }),

  row('Size and vacuum'),
  timeseries('Database size', target(`pg_database_size_bytes{${db}}`, 'size'), { unit: 'bytes' }),
  timeseries('Growth per hour', target(`deriv(pg_database_size_bytes{${db}}[1h]) * 3600`, 'bytes / hour'), { unit: 'bytes' }),
  timeseries('Dead rows by table (top 10)', target(`topk(10, pg_stat_user_tables_n_dead_tup{${db}})`, '{{relname}}')),
  table('Time since last autovacuum (oldest 10)', `topk(10, time() - pg_stat_user_tables_last_autovacuum{${db}} > 0)`, { unit: 's', label: 'since autovacuum' }),
  timeseries('Running autovacuum workers', target('count(pg_stat_activity_autovacuum_timestamp_seconds) or vector(0)', 'workers')),
  timeseries('Transaction id age (wraparound)', target('max(pg_database_wraparound_age_datfrozenxid_seconds)', 'oldest frozen xid age'), { description: 'PostgreSQL forces a vacuum near 2 billion.' }),
], [
  { ...variable('db', 'Database', 'label_values(pg_database_size_bytes{datname!~"template.*|postgres"}, datname)', { multi: false, all: false }), current: {} },
]);

// ── 4. Redis ─────────────────────────────────────────────────────────────────────────────────────

const appHitRatio = `sum(rate(taskflow_cache_lookups_total{result="hit"}[${RATE}])) / sum(rate(taskflow_cache_lookups_total{result=~"hit|miss"}[${RATE}]))`;
const redis = dashboard('taskflow-redis', 'TaskFlow · Redis performance', 'The shared cache: hit rate seen by the API, Redis memory, evictions, clients, command latency, invalidations and failures.', [
  stat('Redis', 'redis_up', { steps: inverse(1, 0.5), w: 3 }),
  stat('API cache hit ratio', appHitRatio, { unit: 'percentunit', w: 5, steps: inverse(0.6, 0.3), description: 'hit / (hit + miss) of @Cached reads. Bypassed reads (inside write transactions) are excluded.' }),
  stat('Memory used', 'redis_memory_used_bytes / (redis_memory_max_bytes > 0)', { unit: 'percentunit', w: 4, steps: traffic(0.75, 0.9) }),
  stat('Clients', 'redis_connected_clients', { w: 4 }),
  stat('Evictions (range)', 'sum(increase(redis_evicted_keys_total[$__range]))', { w: 4, steps: traffic(1, 1000) }),
  stat('Cache errors (range)', 'sum(increase(taskflow_cache_errors_total[$__range])) or vector(0)', { w: 4, steps: traffic(1, 100) }),

  row('Hit rate'),
  timeseries('API cache lookups by result', target(`sum by (result) (rate(taskflow_cache_lookups_total[${RATE}]))`, '{{result}}'), { unit: 'ops', stack: true }),
  timeseries('Hit ratio (API and Redis)', [
    target(appHitRatio, 'API @Cached reads'),
    target(`sum(rate(redis_keyspace_hits_total[${RATE}])) / (sum(rate(redis_keyspace_hits_total[${RATE}])) + sum(rate(redis_keyspace_misses_total[${RATE}])))`, 'Redis keyspace'),
  ], { unit: 'percentunit', min: 0, max: 1 }),
  timeseries('Lookups by scope', target(`sum by (scope, result) (rate(taskflow_cache_lookups_total[${RATE}]))`, '{{scope}} {{result}}'), { unit: 'ops' }),
  timeseries('Fills: stored or skipped', target(`sum by (result) (rate(taskflow_cache_fills_total[${RATE}]))`, '{{result}}'), { unit: 'ops', description: 'Skipped means an invalidation overlapped the read, so the possibly stale result was not cached.' }),

  row('Memory and clients'),
  timeseries('Memory', [
    target('redis_memory_used_bytes', 'used'),
    target('redis_memory_max_bytes', 'maxmemory'),
    target('redis_memory_used_rss_bytes', 'rss'),
  ], { unit: 'bytes' }),
  timeseries('Evicted and expired keys', [
    target(`rate(redis_evicted_keys_total[${RATE}])`, 'evicted'),
    target(`rate(redis_expired_keys_total[${RATE}])`, 'expired'),
  ], { unit: 'ops' }),
  timeseries('Clients', [
    target('redis_connected_clients', 'connected'),
    target('redis_blocked_clients', 'blocked'),
  ]),
  timeseries('Keys', target('sum(redis_db_keys)', 'keys')),

  row('Commands, invalidation and failures'),
  timeseries('Mean command latency (top 10)', target(`topk(10, sum by (cmd) (rate(redis_commands_duration_seconds_total[${RATE}])) / sum by (cmd) (rate(redis_commands_total[${RATE}]) > 0))`, '{{cmd}}'), { unit: 's' }),
  timeseries('Commands per second (top 10)', target(`topk(10, sum by (cmd) (rate(redis_commands_total[${RATE}])))`, '{{cmd}}'), { unit: 'ops' }),
  timeseries('Invalidated tags per second', target(`sum(rate(taskflow_cache_invalidated_tags_total[${RATE}]))`, 'tags'), { unit: 'ops' }),
  timeseries('Cache failures by operation', target(`sum by (operation) (rate(taskflow_cache_errors_total[${RATE}]))`, '{{operation}}'), { unit: 'ops', description: 'read, snapshot and write failures fall through to PostgreSQL; invalidate failures leave entries until they expire.' }),
]);

// ── 5. Task management ───────────────────────────────────────────────────────────────────────────

const taskWrites = 'createTask|createTaskInSpace|updateTask|relocateTask|deleteTask|watchTask|relateTasks|unrelateTasks';
const taskReads = 'searchTasks|taskWindow|task|taskByNumber|subtasks|sprintTasks|backlog|taskActivity|taskRelations';
const tq = 'taskflow_task_query_duration_seconds';
const tasks = dashboard('taskflow-tasks', 'TaskFlow · Task management', 'User-facing task operations (GraphQL time, including cache hits) and the database time of list reads (cache misses), by kind of read.', [
  stat('Task writes / s', `sum(rate(taskflow_graphql_duration_seconds_count{field=~"${taskWrites}"}[${RATE}]))`, { unit: 'reqps', w: 6, decimals: 2 }),
  stat('updateTask p95', `histogram_quantile(0.95, sum by (le) (rate(taskflow_graphql_duration_seconds_bucket{field="updateTask"}[${RATE}])))`, { unit: 's', w: 6, steps: traffic(0.3, 1) }),
  stat('searchTasks p95', `histogram_quantile(0.95, sum by (le) (rate(taskflow_graphql_duration_seconds_bucket{field="searchTasks"}[${RATE}])))`, { unit: 's', w: 6, steps: traffic(0.3, 1) }),
  stat('First page p95 (database)', `histogram_quantile(0.95, sum by (le) (rate(${tq}_bucket{page="first"}[${RATE}])))`, { unit: 's', w: 6, steps: traffic(0.2, 0.5) }),

  row('Writes'),
  timeseries('Task creation and update latency (p95)', p95By('taskflow_graphql_duration_seconds', `field=~"${taskWrites}"`, 'field'), { unit: 's' }),
  timeseries('Task writes per second', target(`sum by (field) (rate(taskflow_graphql_duration_seconds_count{field=~"${taskWrites}"}[${RATE}]))`, '{{field}}'), { unit: 'reqps', stack: true }),
  timeseries('Bulk edits (updateTask bursts)', target(`sum(rate(taskflow_graphql_duration_seconds_count{field="updateTask"}[1m]))`, 'updateTask / s'), { unit: 'reqps', description: 'The bulk bar sends one updateTask per selected task; bursts here are bulk edits.' }),
  timeseries('Database queries per task write (mean)', target(`sum by (field) (rate(taskflow_graphql_db_queries_sum{field=~"${taskWrites}"}[${RATE}])) / sum by (field) (rate(taskflow_graphql_db_queries_count{field=~"${taskWrites}"}[${RATE}]))`, '{{field}}')),

  row('Reads (GraphQL, including cache hits)'),
  timeseries('Task read latency (p95)', p95By('taskflow_graphql_duration_seconds', `field=~"${taskReads}"`, 'field'), { unit: 's' }),
  timeseries('Task reads per second', target(`sum by (field) (rate(taskflow_graphql_duration_seconds_count{field=~"${taskReads}"}[${RATE}]))`, '{{field}}'), { unit: 'reqps', stack: true }),

  row('List reads (database time, cache misses)'),
  timeseries('First page vs deep page (search, p95)', p95By(tq, 'query="search"', 'page'), { unit: 's', description: 'Offset pages beyond the first; list views in manual order use cursor windows instead.' }),
  timeseries('Cursor pagination (taskWindow, p95)', p95By(tq, 'query="window"', 'page'), { unit: 's', description: 'first: the opening window; next: each continuation after a cursor.' }),
  timeseries('Search by filter kind (p95)', p95By(tq, 'query="search"', 'filter'), { unit: 's', description: 'text: search box; filter: structured filters; none: plain list.' }),
  timeseries('Board and list loads by scope (p95)', p95By(tq, '', 'scope'), { unit: 's', description: 'list: one list (list view, board); space: a whole project; workspace: workspace-wide searches such as My Tasks.' }),
  timeseries('List reads per second', target(`sum by (query, page) (rate(${tq}_count[${RATE}]))`, '{{query}} {{page}}'), { unit: 'reqps', stack: true }),
  timeseries('List read latency (p50, p95, p99)', quantiles(tq, ''), { unit: 's' }),
]);

// ── 6. Background jobs ───────────────────────────────────────────────────────────────────────────

const jobs = dashboard('taskflow-jobs', 'TaskFlow · Background jobs', 'Automation scheduler (waits, scheduled rules, webhook deliveries with retries) and chat retention.', [
  stat('Due waits', 'sum(taskflow_job_backlog{queue="wait"})', { w: 4, steps: traffic(100, 1000) }),
  stat('Due webhooks', 'sum(taskflow_job_backlog{queue="webhook"})', { w: 4, steps: traffic(50, 500) }),
  stat('Oldest due item', 'max(taskflow_job_backlog_oldest_seconds)', { unit: 's', w: 4, steps: traffic(300, 900) }),
  stat('Failed passes (range)', 'sum(increase(taskflow_job_run_duration_seconds_count{outcome!="ok"}[$__range])) or vector(0)', { w: 4, steps: traffic(1, 5) }),
  stat('Webhooks given up (range)', 'sum(increase(taskflow_job_items_total{item="webhook", outcome="failed"}[$__range])) or vector(0)', { w: 4, steps: traffic(1, 5) }),
  stat('Since last clean pass', 'time() - max(taskflow_job_last_success_timestamp_seconds{job="automation"})', { unit: 's', w: 4, steps: traffic(300, 1800) }),

  row('Queues'),
  timeseries('Pending (due) items', target('sum by (job, queue) (taskflow_job_backlog)', '{{job}} {{queue}}')),
  timeseries('Oldest pending item age', target('max by (job, queue) (taskflow_job_backlog_oldest_seconds)', '{{job}} {{queue}}'), { unit: 's' }),

  row('Processing'),
  timeseries('Pass duration (p50, p95)', [
    target(`histogram_quantile(0.5, sum by (le, job) (rate(taskflow_job_run_duration_seconds_bucket[${RATE}])))`, 'p50 {{job}}'),
    target(`histogram_quantile(0.95, sum by (le, job) (rate(taskflow_job_run_duration_seconds_bucket[${RATE}])))`, 'p95 {{job}}'),
  ], { unit: 's' }),
  timeseries('Passes by outcome', target(`sum by (job, outcome) (increase(taskflow_job_run_duration_seconds_count[5m]))`, '{{job}} {{outcome}}'), { stack: true }),
  timeseries('Items handled', target(`sum by (job, item, outcome) (rate(taskflow_job_items_total[${RATE}]))`, '{{job}} {{item}} {{outcome}}'), { unit: 'ops' }),
  timeseries('Webhook retries and failures', [
    target(`sum(increase(taskflow_job_items_total{item="webhook", outcome="retry"}[5m]))`, 'retried'),
    target(`sum(increase(taskflow_job_items_total{item="webhook", outcome="failed"}[5m]))`, 'given up'),
  ]),
  timeseries('Time since last clean pass', target('time() - max by (job) (taskflow_job_last_success_timestamp_seconds)', '{{job}}'), { unit: 's' }),
  timeseries('Scheduler busy time', target(`sum by (job) (rate(taskflow_job_run_duration_seconds_sum[${RATE}]))`, '{{job}}'), { unit: 'percentunit', description: 'Share of wall time spent inside job passes.' }),
]);

// ── 7. Infrastructure ────────────────────────────────────────────────────────────────────────────

const svc = 'service';
const infra = dashboard('taskflow-infrastructure', 'TaskFlow · Infrastructure', 'Containers (cAdvisor), the host (Node Exporter), logs (Loki) and the cost of monitoring itself. Needs the monitoring-extended profile.', [
  stat('Host CPU', '1 - avg(rate(node_cpu_seconds_total{mode="idle"}[$__rate_interval]))', { unit: 'percentunit', w: 4, steps: traffic(0.7, 0.9) }),
  stat('Host memory used', '1 - node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes', { unit: 'percentunit', w: 4, steps: traffic(0.8, 0.9) }),
  stat('Fullest disk', 'max(1 - node_filesystem_avail_bytes{fstype!~"tmpfs|overlay|squashfs|ramfs"} / node_filesystem_size_bytes{fstype!~"tmpfs|overlay|squashfs|ramfs"})', { unit: 'percentunit', w: 4, steps: traffic(0.8, 0.9) }),
  stat('Containers', `count(count by (${svc}) (container_last_seen{${svc}!=""}))`, { w: 4 }),
  stat('Restarts (range)', `sum(changes(container_start_time_seconds{${svc}!=""}[$__range])) or vector(0)`, { w: 4, steps: traffic(1, 3) }),
  stat('Targets up', 'sum(up) / count(up)', { unit: 'percentunit', w: 4, steps: inverse(1, 0.9) }),

  row('Containers'),
  timeseries('CPU by service (cores)', target(`sum by (${svc}) (rate(container_cpu_usage_seconds_total{${svc}!=""}[${RATE}]))`, `{{${svc}}}`), { stack: true }),
  timeseries('Memory by service (working set)', target(`sum by (${svc}) (container_memory_working_set_bytes{${svc}!=""})`, `{{${svc}}}`), { unit: 'bytes', stack: true }),
  timeseries('Network received by service', target(`sum by (${svc}) (rate(container_network_receive_bytes_total{${svc}!=""}[${RATE}]))`, `{{${svc}}}`), { unit: 'Bps' }),
  timeseries('Network sent by service', target(`sum by (${svc}) (rate(container_network_transmit_bytes_total{${svc}!=""}[${RATE}]))`, `{{${svc}}}`), { unit: 'Bps' }),
  timeseries('Container restarts', target(`sum by (${svc}) (changes(container_start_time_seconds{${svc}!=""}[15m]))`, `{{${svc}}}`)),
  timeseries('Memory against limit', target(`sum by (${svc}) (container_memory_working_set_bytes{${svc}!=""}) / sum by (${svc}) (container_spec_memory_limit_bytes{${svc}!=""} > 0)`, `{{${svc}}}`), { unit: 'percentunit', max: 1 }),

  row('Host'),
  timeseries('Host CPU by mode', target(`sum by (mode) (rate(node_cpu_seconds_total{mode!="idle"}[${RATE}])) / scalar(count(node_cpu_seconds_total{mode="idle"}))`, '{{mode}}'), { unit: 'percentunit', stack: true }),
  timeseries('Host memory', [
    target('node_memory_MemTotal_bytes - node_memory_MemAvailable_bytes', 'used'),
    target('node_memory_MemAvailable_bytes', 'available'),
  ], { unit: 'bytes', stack: true }),
  timeseries('Disk space used', target('1 - node_filesystem_avail_bytes{fstype!~"tmpfs|overlay|squashfs|ramfs"} / node_filesystem_size_bytes{fstype!~"tmpfs|overlay|squashfs|ramfs"}', '{{mountpoint}}'), { unit: 'percentunit', max: 1 }),
  timeseries('Load average', [target('node_load1', '1m'), target('node_load5', '5m'), target('node_load15', '15m')]),

  row('Monitoring overhead'),
  timeseries('Scrape duration by job', target('max by (job) (scrape_duration_seconds)', '{{job}}'), { unit: 's' }),
  timeseries('Samples scraped by job', target('sum by (job) (scrape_samples_scraped)', '{{job}}')),
  timeseries('Prometheus storage', [
    target('prometheus_tsdb_head_series', 'head series'),
  ]),
  timeseries('Monitoring containers CPU', target(`sum by (${svc}) (rate(container_cpu_usage_seconds_total{${svc}=~"prometheus|grafana|alertmanager|.*exporter|cadvisor|loki|alloy|tempo|otel-collector"}[${RATE}]))`, `{{${svc}}}`), { stack: true }),

  row('Logs'),
  timeseries('Log lines per service', { datasource: LOKI, expr: 'sum by (service) (count_over_time({service=~".+"}[1m]))', legendFormat: '{{service}}', refId: '' }, { stack: true, datasource: LOKI }),
  logs('API warnings and errors', '{service="api"} |~ "(?i)(warn|error)"'),
]);

// ── write ────────────────────────────────────────────────────────────────────────────────────────

const all = { overview, graphql, postgres, redis, tasks, jobs, infrastructure: infra };
const check = process.argv.includes('--check');
let stale = 0;
mkdirSync(OUT, { recursive: true });
for (const [name, value] of Object.entries(all)) {
  const file = join(OUT, `${name}.json`);
  const json = `${JSON.stringify(value, null, 2)}\n`;
  if (check) {
    let current = '';
    try { current = readFileSync(file, 'utf8'); } catch { /* missing */ }
    if (current !== json) { stale++; console.error(`${file} is out of date`); }
  } else {
    writeFileSync(file, json);
  }
}
if (stale) {
  console.error('Run: node infra/observability/grafana/build-dashboards.mjs');
  process.exit(1);
}
console.log(`${check ? 'Checked' : 'Wrote'} ${Object.keys(all).length} dashboards in ${OUT}`);
