import cluster from 'node:cluster';
import { createServer, type Server } from 'node:http';
import { once } from 'node:events';
import type { ApolloServerPlugin } from '@apollo/server';
import { Inject, Injectable, Logger, Module, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { Kind, type OperationDefinitionNode } from 'graphql';
import { AggregatorRegistry, collectDefaultMetrics, Counter, Gauge, Histogram } from 'prom-client';
import type { Pool } from 'pg';
import type { DataSource, EntitySubscriberInterface } from 'typeorm';
import { PG_POOL } from '../database/pg-pool.provider.js';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.schema.js';
import { boundedLabel, currentTelemetry, LATENCY_BUCKETS, metricsAuthorized, metricsRegistry } from './registry.js';

const ERROR_CODES = new Set([
  'BAD_USER_INPUT', 'UNAUTHENTICATED', 'FORBIDDEN', 'NOT_FOUND', 'CONFLICT', 'TOO_MANY_REQUESTS',
  'INTERNAL_SERVER_ERROR', 'GRAPHQL_PARSE_FAILED', 'GRAPHQL_VALIDATION_FAILED', 'PERSISTED_QUERY_NOT_FOUND',
]);

const operations = new Histogram({
  name: 'taskflow_graphql_duration_seconds',
  help: 'Apollo request duration including GraphQL errors returned with HTTP 200.',
  labelNames: ['operation', 'field', 'outcome'] as const,
  buckets: LATENCY_BUCKETS,
  registers: [metricsRegistry],
});
const graphqlErrors = new Counter({
  name: 'taskflow_graphql_errors_total',
  help: 'GraphQL errors by root field and error code, whatever the HTTP status.',
  labelNames: ['operation', 'field', 'code'] as const,
  registers: [metricsRegistry],
});
const queriesPerOperation = new Histogram({
  name: 'taskflow_graphql_db_queries',
  help: 'TypeORM queries run while answering one GraphQL request.',
  labelNames: ['operation', 'field'] as const,
  buckets: [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89],
  registers: [metricsRegistry],
});
const queries = new Histogram({
  name: 'taskflow_db_query_duration_seconds',
  help: 'TypeORM query execution time excluding connection acquisition.',
  labelNames: ['outcome'] as const,
  buckets: LATENCY_BUCKETS,
  registers: [metricsRegistry],
});

/** Pools sampled at scrape time. Filled at bootstrap, so the gauges exist once per process. */
const pools = new Map<string, Pool>();
new Gauge({
  name: 'taskflow_db_pool_connections',
  help: 'PostgreSQL connections currently checked out or idle.',
  labelNames: ['pool', 'state'] as const,
  registers: [metricsRegistry],
  collect() {
    for (const [pool, client] of pools) {
      this.set({ pool, state: 'idle' }, client.idleCount);
      this.set({ pool, state: 'busy' }, client.totalCount - client.idleCount);
    }
  },
});
new Gauge({
  name: 'taskflow_db_pool_waiting',
  help: 'Requests waiting for a PostgreSQL connection at scrape time.',
  labelNames: ['pool'] as const,
  registers: [metricsRegistry],
  collect() {
    for (const [pool, client] of pools) this.set({ pool }, client.waitingCount);
  },
});
new Gauge({
  name: 'taskflow_db_pool_max',
  help: 'Configured maximum connections per pool.',
  labelNames: ['pool'] as const,
  registers: [metricsRegistry],
  collect() {
    for (const [pool, client] of pools) this.set({ pool }, client.options.max ?? 10);
  },
});

let defaultMetrics = false;

/**
 * The root field an operation asks for. Validation has already checked it against
 * the schema, so the value is one of a fixed set of names.
 */
export function rootField(operation: OperationDefinitionNode | null | undefined): string {
  const fields = operation?.selectionSet.selections ?? [];
  if (fields.length !== 1) return fields.length ? 'multiple' : 'unknown';
  return fields[0]!.kind === Kind.FIELD ? fields[0]!.name.value : 'other';
}


/** Made once in a cluster worker, so it answers the primary's metrics requests. */
let workerAggregator: object | undefined;

@Injectable()
export class RuntimeMetrics implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(RuntimeMetrics.name);
  private server?: Server;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @InjectDataSource() private readonly database: DataSource,
    @Inject(PG_POOL) private readonly authPool: Pool,
  ) {}

  private readonly subscriber: EntitySubscriberInterface = {
    afterQuery: ({ executionTime, success }) => {
      const request = currentTelemetry();
      if (request) request.dbQueries++;
      if (executionTime !== undefined) queries.observe({ outcome: success ? 'ok' : 'error' }, executionTime / 1000);
    },
  };

  plugins(): ApolloServerPlugin[] {
    if (!this.env.METRICS_PORT) return [];
    return [{
      async requestDidStart() {
        const stop = operations.startTimer();
        const before = currentTelemetry()?.dbQueries ?? 0;
        return {
          async willSendResponse({ operation, errors }) {
            const labels = { operation: operation?.operation ?? 'unknown', field: rootField(operation) };
            stop({ ...labels, outcome: errors?.length ? 'error' : 'ok' });
            for (const error of errors ?? []) {
              graphqlErrors.inc({ ...labels, code: boundedLabel(error.extensions?.['code'] as string | undefined, ERROR_CODES, 'other') });
            }
            const request = currentTelemetry();
            if (request) queriesPerOperation.observe(labels, request.dbQueries - before);
          },
        };
      },
    }];
  }

  async onApplicationBootstrap(): Promise<void> {
    if (!this.env.METRICS_PORT) return;
    // TypeORM's Postgres driver exposes its primary pg.Pool as master.
    pools.set('orm', (this.database.driver as unknown as { master: Pool }).master);
    pools.set('auth', this.authPool);
    if (!defaultMetrics) collectDefaultMetrics({ register: metricsRegistry });
    defaultMetrics = true;
    this.database.subscribers.push(this.subscriber);
    // In a cluster the primary serves everyone's metrics, summed (see bootstrap/cluster.ts): a worker
    // answers its requests for this registry instead of opening the port itself.
    if (cluster.isWorker) {
      AggregatorRegistry.setRegistries([metricsRegistry]);
      // prom-client starts answering the primary's requests once a worker has made one of these.
      workerAggregator ??= new AggregatorRegistry();
      return;
    }
    const token = this.env.METRICS_TOKEN;
    this.server = createServer((req, res) => {
      if (req.method !== 'GET' || req.url !== '/metrics') {
        res.writeHead(404).end();
        return;
      }
      if (!metricsAuthorized(req, token)) {
        res.writeHead(401, { 'WWW-Authenticate': 'Bearer' }).end();
        return;
      }
      void metricsRegistry.metrics().then(
        (body) => res.writeHead(200, { 'Content-Type': metricsRegistry.contentType }).end(body),
        () => res.writeHead(503).end(),
      );
    });
    // A failing listener must not stop the API from serving: log it and carry on unmonitored.
    this.server.on('error', (error) => this.logger.error(`Metrics listener failed: ${error.message}`));
    this.server.listen(this.env.METRICS_PORT, this.env.METRICS_HOST);
    await Promise.race([once(this.server, 'listening'), once(this.server, 'error')]);
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.env.METRICS_PORT) return;
    const index = this.database.subscribers.indexOf(this.subscriber);
    if (index !== -1) this.database.subscribers.splice(index, 1);
    pools.clear();
    if (this.server?.listening) await new Promise<void>((resolve) => this.server!.close(() => resolve()));
  }
}

@Module({ providers: [RuntimeMetrics], exports: [RuntimeMetrics] })
export class MetricsModule {}
