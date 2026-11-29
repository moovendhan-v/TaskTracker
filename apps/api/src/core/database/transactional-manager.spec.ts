import type { DataSource, EntityManager } from 'typeorm';
import { describe, expect, it } from 'vitest';
import { TransactionalManager } from './transactional-manager.js';

/** A data source whose transactions log when they commit or roll back. */
function fakeDataSource(log: string[]): DataSource {
  const manager = { query: () => Promise.resolve([]) } as unknown as EntityManager;
  return {
    manager,
    transaction: async <T,>(work: (manager: EntityManager) => Promise<T>): Promise<T> => {
      try {
        const result = await work(manager);
        log.push('commit');
        return result;
      } catch (error) {
        log.push('rollback');
        throw error;
      }
    },
  } as unknown as DataSource;
}

describe('TransactionalManager.afterCommit', () => {
  it('runs hooks after the commit and before the work returns, once for nested scopes', async () => {
    const log: string[] = [];
    const transactional = new TransactionalManager(fakeDataSource(log));
    await transactional.runInScope({ kind: 'platform' }, async () => {
      await transactional.afterCommit(async () => {
        log.push(`outer hook (in a transaction: ${transactional.inTransaction})`);
      });
      await transactional.runInScope({ kind: 'user', userId: 'u1' }, async () => {
        await transactional.afterCommit(async () => {
          log.push('inner hook');
        });
      });
      log.push('work done');
    });
    log.push('returned');
    expect(log).toEqual(['work done', 'commit', 'outer hook (in a transaction: false)', 'inner hook', 'returned']);
  });

  it('skips hooks when the transaction rolls back', async () => {
    const log: string[] = [];
    const transactional = new TransactionalManager(fakeDataSource(log));
    await expect(
      transactional.runInTransaction(async () => {
        await transactional.afterCommit(async () => {
          log.push('hook');
        });
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(log).toEqual(['rollback']);
  });

  it('runs a hook at once outside a transaction, and a failing hook does not fail the work', async () => {
    const log: string[] = [];
    const transactional = new TransactionalManager(fakeDataSource(log));
    await transactional.afterCommit(async () => {
      log.push('now');
    });
    expect(log).toEqual(['now']);
    await expect(
      transactional.runInTransaction(async () => {
        await transactional.afterCommit(() => Promise.reject(new Error('hook failed')));
        return 'ok';
      }),
    ).resolves.toBe('ok');
  });
});
