import 'reflect-metadata';
import cluster from 'node:cluster';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { API_PREFIX } from './bootstrap/api-prefix.js';
import { mountAuthRoutes } from './bootstrap/auth-routes.bootstrap.js';
import { applyBodyParsers } from './bootstrap/body-parsers.bootstrap.js';
import { mountWebhookParsers } from './bootstrap/webhook-routes.bootstrap.js';
import { monitorRequests } from './bootstrap/performance.bootstrap.js';
import { applySecurity } from './bootstrap/security.bootstrap.js';
import { runPrimary, workerCount } from './bootstrap/cluster.js';
import { applyValidation } from './bootstrap/validation.bootstrap.js';
import { rejectStrayUpgrades } from './bootstrap/websocket.bootstrap.js';
import { ENV } from './config/config.module.js';
import { loadEnv, type Env } from './config/env.schema.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
    logger: ['log', 'warn', 'error'],
  });
  const env = app.get<Env>(ENV);

  monitorRequests(app);
  applySecurity(app, env);
  mountAuthRoutes(app);
  mountWebhookParsers(app);
  applyBodyParsers(app);
  app.setGlobalPrefix(API_PREFIX);
  applyValidation(app, env);
  rejectStrayUpgrades(app);
  app.enableShutdownHooks();

  await app.listen(env.PORT);
  Logger.log(`TaskFlow API listening on port ${env.PORT}`, 'Bootstrap');
}

// API_WORKERS above 1: this process becomes the cluster's primary and forks the API processes
// (which run bootstrap and share PORT). Otherwise it is the API, exactly as with one process.
if (cluster.isPrimary) {
  const env = loadEnv();
  const workers = workerCount(env.API_WORKERS);
  if (workers > 1) runPrimary(env, workers);
  else void bootstrap();
} else {
  void bootstrap();
}
