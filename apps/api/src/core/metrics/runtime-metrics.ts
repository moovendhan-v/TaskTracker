import { createServer, type Server } from 'node:http';
import { once } from 'node:events';
import type { ApolloServerPlugin } from '@apollo/server';
import { Inject, Injectable, Module, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { collectDefaultMetrics, Gauge, Histogram, Registry } from 'prom-client';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/pg-pool.provider.js';
import type { DataSource, EntitySubscriberInterface } from 'typeorm';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.schema.js';

const buckets = [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

@Injectable()
export class RuntimeMetrics implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly registry = new Registry();
  private server?: Server;
  private readonly operations = new Histogram({
    name: 'taskflow_graphql_duration_seconds',
    help: 'Apollo request duration including GraphQL errors returned with HTTP 200.',
    labelNames: ['operation', 'outcome'] as const, buckets, registers: [this.registry],
  });
  private readonly queries = new Histogram({
    name: 'taskflow_db_query_duration_seconds',
    help: 'TypeORM query execution time excluding connection acquisition.',
    labelNames: ['outcome'] as const, buckets, registers: [this.registry],
  });

  constructor(
    @Inject(ENV) private readonly env: Env,
    @InjectDataSource() private readonly database: DataSource,
    @Inject(PG_POOL) private readonly authPool: Pool,
  ) {}

  private monitorPools(): void {
    // TypeORM's Postgres driver exposes its primary pg.Pool as master.
    const primary = (this.database.driver as unknown as { master: Pool }).master;
    const pools = { orm: primary, auth: this.authPool };
    new Gauge({
      name: 'taskflow_db_pool_connections',
      help: 'PostgreSQL connections currently checked out or idle.',
      labelNames: ['pool', 'state'] as const,
      registers: [this.registry],
      collect() {
        for (const [pool, client] of Object.entries(pools)) {
          this.set({ pool, state: 'idle' }, client.idleCount);
          this.set({ pool, state: 'busy' }, client.totalCount - client.idleCount);
        }
      },
    });
    new Gauge({
      name: 'taskflow_db_pool_waiting',
      help: 'Requests waiting for a PostgreSQL connection at scrape time.',
      labelNames: ['pool'] as const,
      registers: [this.registry],
      collect() {
        for (const [pool, client] of Object.entries(pools)) this.set({ pool }, client.waitingCount);
      },
    });
  }

  private readonly subscriber: EntitySubscriberInterface = {
    afterQuery: ({ executionTime, success }) => {
      if (executionTime !== undefined) this.queries.observe({ outcome: success ? 'ok' : 'error' }, executionTime / 1000);
    },
  };

  plugins(): ApolloServerPlugin[] {
    if (!this.env.METRICS_PORT) return [];
    const operations = this.operations;
    return [{
      async requestDidStart() {
        const stop = operations.startTimer();
        return {
          async willSendResponse({ operation, errors }) {
            stop({ operation: operation?.operation ?? 'unknown', outcome: errors?.length ? 'error' : 'ok' });
          },
        };
      },
    }];
  }

  async onApplicationBootstrap(): Promise<void> {
    if (!this.env.METRICS_PORT) return;
    this.monitorPools();
    collectDefaultMetrics({ register: this.registry });
    this.server = createServer((req, res) => {
      if (req.method !== 'GET' || req.url !== '/metrics') {
        res.writeHead(404).end();
        return;
      }
      void this.registry.metrics().then(
        (body) => res.writeHead(200, { 'Content-Type': this.registry.contentType }).end(body),
        () => res.writeHead(503).end(),
      );
    });
    this.server.listen(this.env.METRICS_PORT, '127.0.0.1');
    await once(this.server, 'listening');
    this.database.subscribers.push(this.subscriber);
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.server) return;
    const index = this.database.subscribers.indexOf(this.subscriber);
    if (index !== -1) this.database.subscribers.splice(index, 1);
    await new Promise<void>((resolve) => this.server!.close(() => resolve()));
  }
}

@Module({ providers: [RuntimeMetrics], exports: [RuntimeMetrics] })
export class MetricsModule {}
