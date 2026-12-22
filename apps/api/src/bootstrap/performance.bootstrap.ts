import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { Counter, Gauge, Histogram } from 'prom-client';
import { boundedLabel, LATENCY_BUCKETS, metricsRegistry, runWithTelemetry } from '../core/metrics/registry.js';
import { API_PREFIX } from './api-prefix.js';

const logger = new Logger('HttpPerformance');
const SLOW_MS = 1_000;
const ROUTES = new Set(['graphql', 'auth', 'storage', 'health']);
const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD']);
/** A caller's own id is kept for log correlation only when it looks like one. */
const REQUEST_ID = /^[A-Za-z0-9._:-]{8,128}$/;

const requestDuration = new Histogram({
  name: 'taskflow_http_request_duration_seconds',
  help: 'HTTP request duration by route group, method and status class.',
  labelNames: ['route', 'method', 'status_class'] as const,
  buckets: LATENCY_BUCKETS,
  registers: [metricsRegistry],
});
const inFlight = new Gauge({
  name: 'taskflow_http_requests_in_flight',
  help: 'HTTP requests currently being handled.',
  labelNames: ['route'] as const,
  registers: [metricsRegistry],
});
const responseSize = new Histogram({
  name: 'taskflow_http_response_size_bytes',
  help: 'Response body size from Content-Length, by route group.',
  labelNames: ['route'] as const,
  buckets: [256, 1_024, 4_096, 16_384, 65_536, 262_144, 1_048_576, 4_194_304],
  registers: [metricsRegistry],
});
const aborted = new Counter({
  name: 'taskflow_http_requests_aborted_total',
  help: 'Requests whose connection closed before the response finished.',
  labelNames: ['route'] as const,
  registers: [metricsRegistry],
});

/** Keep labels bounded. Raw URLs may contain signed links, identifiers or query text. */
export function routeGroup(path: string): string {
  const group = path.split('/', 4);
  return group[1] === API_PREFIX ? boundedLabel(group[2], ROUTES, 'other') : 'other';
}

export function statusClass(status: number, completed: boolean): string {
  return completed ? `${Math.floor(status / 100)}xx` : 'aborted';
}

export function requestSample(path: string, status: number, durationMs: number, completed: boolean) {
  if (completed && durationMs < SLOW_MS && status < 500) return null;
  return { event: 'http.request', route: routeGroup(path), status: completed ? status : null, durationMs: Math.round(durationMs) };
}

export function requestIdFrom(header: string | string[] | undefined): string {
  return typeof header === 'string' && REQUEST_ID.test(header) ? header : randomUUID();
}

export function monitorRequests(app: NestExpressApplication): void {
  app.use((request: Request, response: Response, next: NextFunction) => {
    const started = performance.now();
    const path = request.path;
    const route = routeGroup(path);
    const requestId = requestIdFrom(request.headers['x-request-id']);
    response.setHeader('X-Request-Id', requestId);
    inFlight.inc({ route });
    response.once('close', () => {
      inFlight.dec({ route });
      const durationMs = performance.now() - started;
      const completed = response.writableFinished;
      const method = boundedLabel(request.method, METHODS, 'other');
      requestDuration.observe({ route, method, status_class: statusClass(response.statusCode, completed) }, durationMs / 1000);
      const length = Number(response.getHeader('content-length'));
      if (completed && Number.isFinite(length)) responseSize.observe({ route }, length);
      if (!completed) aborted.inc({ route });
      const sample = requestSample(path, response.statusCode, durationMs, completed);
      if (sample) logger.warn({ ...sample, requestId });
    });
    runWithTelemetry({ requestId, dbQueries: 0 }, next);
  });
}
