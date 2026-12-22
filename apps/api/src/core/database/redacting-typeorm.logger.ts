import { Logger as NestLogger } from '@nestjs/common';
import type { Logger as TypeOrmLogger } from 'typeorm';

const MAX_SQL = 300;

/**
 * TypeORM's console logger prints each failed query's bound parameters, which hold ids, emails
 * and search text. This one logs the error and the SQL (placeholders only), never the parameters.
 */
export class RedactingTypeOrmLogger implements TypeOrmLogger {
  private readonly logger = new NestLogger('Database');

  constructor(private readonly levels: readonly ('error' | 'warn')[]) {}

  logQuery(): void {}

  logQueryError(error: string | Error, query: string): void {
    if (!this.levels.includes('error')) return;
    const message = typeof error === 'string' ? error : error.message;
    this.logger.error(`query failed: ${message} -- ${query.replace(/\s+/g, ' ').slice(0, MAX_SQL)}`);
  }

  logQuerySlow(time: number, query: string): void {
    if (this.levels.includes('warn')) this.logger.warn(`slow query (${time} ms): ${query.replace(/\s+/g, ' ').slice(0, MAX_SQL)}`);
  }

  logSchemaBuild(): void {}

  logMigration(message: string): void {
    this.logger.log(message);
  }

  log(level: 'log' | 'info' | 'warn', message: unknown): void {
    if (level === 'warn' && this.levels.includes('warn')) this.logger.warn(String(message));
  }
}
