import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RedactingTypeOrmLogger } from './redacting-typeorm.logger.js';

describe('RedactingTypeOrmLogger', () => {
  afterEach(() => vi.restoreAllMocks());

  it('logs a failed query and its SQL but never its parameters', () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const logger = new RedactingTypeOrmLogger(['error']);
    // TypeORM also passes the bound values; they must never reach the log line.
    const log = logger.logQueryError.bind(logger) as (error: Error, query: string, parameters: unknown[]) => void;
    log(new Error('canceling statement due to statement timeout'), 'SELECT *\n  FROM task WHERE title ILIKE $1', ['%secret project%', 'ada@example.com']);
    const [line] = error.mock.calls[0] as [string];
    expect(line).toBe('query failed: canceling statement due to statement timeout -- SELECT * FROM task WHERE title ILIKE $1');
    expect(line).not.toMatch(/secret project|ada@example\.com/);
  });

  it('stays quiet for levels that are off', () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    new RedactingTypeOrmLogger(['error']).logQuerySlow(5000, 'SELECT 1');
    expect(warn).not.toHaveBeenCalled();
  });
});
