import type { DataSource, EntityManager } from 'typeorm';
import { describe, expect, it } from 'vitest';
import { TransactionalManager } from '../database/transactional-manager.js';
import { InProcessEventBus } from '../events/in-process-event-bus.js';
import { EventStream } from '../realtime/event-stream.js';
import { CacheInvalidator } from './cache-invalidator.js';
import { MemoryCacheStore } from './memory.cache-store.js';

const OPTIONS = { ttlSeconds: 60, tags: ['t1'] };

function setup() {
  const cache = new MemoryCacheStore();
  const manager = { query: () => Promise.resolve([]) } as unknown as EntityManager;
  const dataSource = { manager, transaction: <T,>(work: (m: EntityManager) => Promise<T>) => work(manager) } as unknown as DataSource;
  const transactional = new TransactionalManager(dataSource);
  const invalidator = new CacheInvalidator(cache, new InProcessEventBus(), new EventStream(), transactional);
  return { cache, transactional, invalidator };
}

describe('CacheInvalidator.invalidate', () => {
  it('drops entries again after the commit, so a read cached mid-transaction is gone before the work returns', async () => {
    const { cache, transactional, invalidator } = setup();
    await cache.set('k', 'old', OPTIONS);
    await transactional.runInTransaction(async () => {
      await invalidator.invalidate(['t1']);
      expect(await cache.get('k')).toBeUndefined();
      // A concurrent read that still saw the uncommitted change's old rows caches them.
      await cache.set('k', 'old', OPTIONS);
    });
    expect(await cache.get('k')).toBeUndefined();
  });

  it('drops entries at once outside a transaction', async () => {
    const { cache, invalidator } = setup();
    await cache.set('k', 'old', OPTIONS);
    await invalidator.invalidate(['t1']);
    expect(await cache.get('k')).toBeUndefined();
  });
});
