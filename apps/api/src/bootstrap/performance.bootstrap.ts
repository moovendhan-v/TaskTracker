import { Logger } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { API_PREFIX } from './api-prefix.js';

const logger = new Logger('HttpPerformance');
const SLOW_MS = 1_000;

/** Keep labels bounded. Raw URLs may contain signed links, identifiers or query text. */
export function requestSample(path: string, status: number, durationMs: number, completed: boolean) {
  if (completed && durationMs < SLOW_MS && status < 500) return null;
  const group = path.split('/', 4);
  const route = group[1] === API_PREFIX && ['graphql', 'auth', 'storage', 'health'].includes(group[2] ?? '') ? group[2] : 'other';
  return { event: 'http.request', route, status: completed ? status : null, durationMs: Math.round(durationMs) };
}

export function monitorRequests(app: NestExpressApplication): void {
  app.use((request: Request, response: Response, next: NextFunction) => {
    const started = performance.now();
    const path = request.path;
    response.once('close', () => {
      const sample = requestSample(path, response.statusCode, performance.now() - started, response.writableFinished);
      if (sample) logger.warn(sample);
    });
    next();
  });
}
