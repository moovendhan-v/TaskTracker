import type { DataSourceOptions } from 'typeorm';
import type { Env } from '../../config/env.schema.js';
import { SnakeNamingStrategy } from './snake-naming.strategy.js';
import { ORM_ENTITIES } from './orm-entities.js';
import { MIGRATIONS } from './migrations/index.js';
import { RedactingTypeOrmLogger } from './redacting-typeorm.logger.js';

export interface DataSourceOverrides {
  /** Connection string; defaults to DATABASE_URL. */
  url?: string;
  /**
   * Gives every connection the platform row-level security scope. Only for
   * operator processes (migrations), never for the API.
   */
  platformScope?: boolean;
}

export function buildDataSourceOptions(env: Env, overrides: DataSourceOverrides = {}): DataSourceOptions {
  return {
    type: 'postgres',
    url: overrides.url ?? env.DATABASE_URL,
    ssl: env.DATABASE_SSL ? { rejectUnauthorized: true } : false,
    entities: ORM_ENTITIES,
    migrations: MIGRATIONS,
    namingStrategy: new SnakeNamingStrategy(),
    synchronize: false,
    migrationsRun: false,
    logging: true,
    logger: new RedactingTypeOrmLogger(env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error']),
    extra: {
      max: env.DATABASE_POOL_MAX,
      statement_timeout: 10_000,
      ...(overrides.platformScope ? { options: '-c app.scope=platform' } : {}),
    },
  };
}
