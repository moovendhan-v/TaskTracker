import cluster from 'node:cluster';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { availableParallelism } from 'node:os';
import { Logger } from '@nestjs/common';
import { AggregatorRegistry } from 'prom-client';
import type { Env } from '../config/env.schema.js';
import { metricsAuthorized } from '../core/metrics/registry.js';

/** `API_WORKERS=auto` never starts more than this: each process brings its own database pools. */
export const MAX_AUTO_WORKERS = 8;

/** How many API processes to run for the API_WORKERS setting. */
export function workerCount(setting: Env['API_WORKERS'], cores = availableParallelism()): number {
  return setting === 'auto' ? Math.max(1, Math.min(cores, MAX_AUTO_WORKERS)) : setting;
}

/** More exits than this per worker within a minute means they can't start (e.g. no database): give up. */
const EXITS_PER_WORKER_PER_MINUTE = 5;

/**
 * The cluster's primary process. It runs no Nest app: it forks the workers (which share PORT),
 * replaces one that exits, passes a shutdown signal on to all of them, and serves their metrics
 * summed (prom-client's AggregatorRegistry) on METRICS_PORT, which the workers don't open.
 */
export function runPrimary(env: Env, count: number): void {
  const logger = new Logger('Cluster');
  // One first-run setup token for every worker, so the one a worker logs works on any of them.
  const setupToken = randomBytes(24).toString('base64url');
  const fork = () => cluster.fork({ CLUSTER_SETUP_TOKEN: setupToken });
  let stopping = false;
  const exits: number[] = [];

  cluster.on('exit', (worker, code, signal) => {
    if (stopping) {
      if (Object.keys(cluster.workers ?? {}).length === 0) process.exit(0);
      return;
    }
    const now = Date.now();
    exits.push(now);
    while (exits.length && now - exits[0]! > 60_000) exits.shift();
    if (exits.length > count * EXITS_PER_WORKER_PER_MINUTE) {
      logger.error(`API workers keep exiting (last: ${signal ?? `code ${code}`}); stopping`);
      process.exit(1);
    }
    logger.error(`API worker ${worker.process.pid} exited (${signal ?? `code ${code}`}); starting another`);
    setTimeout(fork, Math.min(5_000, 250 * exits.length));
  });

  const stop = (signal: NodeJS.Signals) => {
    if (stopping) return;
    stopping = true;
    for (const worker of Object.values(cluster.workers ?? {})) worker?.process.kill(signal);
    // Workers finish their requests (enableShutdownHooks); don't wait forever.
    setTimeout(() => process.exit(1), 30_000).unref();
  };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));

  if (env.METRICS_PORT) void serveClusterMetrics(env, logger);
  logger.log(`Starting ${count} API workers on port ${env.PORT}`);
  for (let i = 0; i < count; i++) fork();
}

async function serveClusterMetrics(env: Env, logger: Logger): Promise<void> {
  const aggregator = new AggregatorRegistry();
  const server = createServer((req, res) => {
    if (req.method !== 'GET' || req.url !== '/metrics') {
      res.writeHead(404).end();
      return;
    }
    if (!metricsAuthorized(req, env.METRICS_TOKEN)) {
      res.writeHead(401, { 'WWW-Authenticate': 'Bearer' }).end();
      return;
    }
    aggregator.clusterMetrics().then(
      (body) => res.writeHead(200, { 'Content-Type': aggregator.contentType }).end(body),
      () => res.writeHead(503).end(),
    );
  });
  // As in a single process: a failing listener leaves the API serving, unmonitored.
  server.on('error', (error) => logger.error(`Metrics listener failed: ${error.message}`));
  server.listen(env.METRICS_PORT, env.METRICS_HOST);
  await Promise.race([once(server, 'listening'), once(server, 'error')]);
}
