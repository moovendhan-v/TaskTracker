import { describe, expect, it } from 'vitest';
import { MemoryCacheStore } from './memory.cache-store.js';

describe('MemoryCacheStore', () => {
  it('returns a copy of what was stored until it expires', async () => {
    let now = 1_000;
    const store = new MemoryCacheStore(() => now);
    const value = { items: [1, 2] };
    await store.set('k', value, { ttlSeconds: 10, tags: [] });
    value.items.push(3);

    expect(await store.get('k')).toEqual({ items: [1, 2] });
    now += 10_000;
    expect(await store.get('k')).toBeUndefined();
  });

  it('keeps null results, so "no access" is cached too', async () => {
    const store = new MemoryCacheStore();
    await store.set('k', null, { ttlSeconds: 10, tags: [] });
    expect(await store.get('k')).toBeNull();
  });

  it('drops every entry filed under an invalidated tag, and only those', async () => {
    const store = new MemoryCacheStore();
    await store.set('a', 1, { ttlSeconds: 60, tags: ['t1'] });
    await store.set('b', 2, { ttlSeconds: 60, tags: ['t1', 't2'] });
    await store.set('c', 3, { ttlSeconds: 60, tags: ['t2'] });

    await store.invalidateTags(['t1']);

    expect(await store.get('a')).toBeUndefined();
    expect(await store.get('b')).toBeUndefined();
    expect(await store.get('c')).toBe(3);
  });

  it('removes every old tag when a key expires, is replaced or is invalidated', async () => {
    let now = 0;
    const store = new MemoryCacheStore(() => now);
    const old = { ttlSeconds: 1, tags: ['old', 'other'] };
    for (const key of ['expired', 'replaced', 'invalidated']) await store.set(key, 1, old);
    await store.set('replaced', 2, { ttlSeconds: 60, tags: ['new'] });
    now = 1000;
    expect(await store.get('expired')).toBeUndefined();
    await store.invalidateTags(['other']);
    expect(await store.get('replaced')).toBe(2);
    expect(store['tags'].size).toBe(1);
  });

  it('bounds the reverse index when distinct keys churn past capacity', async () => {
    const store = new MemoryCacheStore();
    for (let i = 0; i < 10_000; i++) await store.set(String(i), i, { ttlSeconds: 60, tags: ['tag-' + i] });
    expect(store['tags'].size).toBe(5000);
    expect(await store.get('0')).toBeUndefined();
    expect(await store.get('9999')).toBe(9999);
  });

  it('cannot reuse a stale generation after invalidation history rolls over', async () => {
    const store = new MemoryCacheStore();
    const tags = ['task', 'status'];
    await store.invalidateTags(tags);
    const before = store.generation(tags);
    await store.invalidateTags(['task']);
    await store.invalidateTags(Array.from({ length: 20_000 }, (_, i) => 'tag-' + i));
    expect(store.generation(tags)).toBeGreaterThan(before);
    expect(store['generations'].size).toBeLessThanOrEqual(10_000);
  });
});
