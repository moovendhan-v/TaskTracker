import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { RedisCacheStore } from './redis.cache-store.js';

const url = process.env['TEST_REDIS_URL'];
it.skipIf(!url)('fences a stale fill across API replicas when any tag changes', async () => {
  const reader = new RedisCacheStore(url!);
  const writer = new RedisCacheStore(url!);
  const key = randomUUID();
  const tags = [key + ':a', key + ':b'];
  const options = { tags, ttlSeconds: 60 };
  try {
    await expect.poll(() => reader.isHealthy()).toBe(true);
    await expect.poll(() => writer.isHealthy()).toBe(true);
    await reader.fill(key, options, async () => {
      await writer.invalidateTags([tags[1]!]);
      await writer.fill(key, options, () => 'fresh');
      return 'stale';
    });
    expect(await reader.get(key)).toBe('fresh');
    await writer.invalidateTags([tags[0]!]);
    expect(await reader.get(key)).toBeUndefined();
  } finally {
    await writer.invalidateTags(tags);
    await Promise.all([reader.close(), writer.close()]);
  }
});
