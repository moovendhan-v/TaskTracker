import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { Redis } from 'ioredis';
import { cacheErrors, cacheFills } from './cache.metrics.js';
import { CacheStore, type CacheWriteOptions } from './cache-store.port.js';

/** Cache calls give up quickly: a slow cache is worse than no cache. */
const COMMAND_TIMEOUT_MS = 250;

/** Deletes every key filed under the given tag sets, then the sets themselves, in one round trip. */
const INVALIDATE_SCRIPT = `
for _, tag in ipairs(KEYS) do
  local keys = redis.call('SMEMBERS', tag)
  for i = 1, #keys, 500 do
    redis.call('UNLINK', unpack(keys, i, math.min(i + 499, #keys)))
  end
  redis.call('UNLINK', tag, 'version:' .. tag)
end
return 0`;

// A token is shared across readers until invalidation. Expiry or eviction also
// cancels pending fills, since a missing token can never match an earlier UUID.
const SNAPSHOT_SCRIPT = `
local versions = {}
for i, tag in ipairs(KEYS) do
  local version = 'version:' .. tag
  redis.call('SET', version, ARGV[1], 'NX', 'EX', 300)
  versions[i] = redis.call('GET', version)
end
return versions`;

// Compare and publish atomically. KEYS[1] is the entry, the rest are its tags.
const WRITE_SCRIPT = `
for i = 2, #KEYS do
  if ARGV[i + 1] and redis.call('GET', 'version:' .. KEYS[i]) ~= ARGV[i + 1] then return 0 end
end
redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
for i = 2, #KEYS do
  redis.call('SADD', KEYS[i], KEYS[1])
  redis.call('EXPIRE', KEYS[i], ARGV[2], 'NX')
  redis.call('EXPIRE', KEYS[i], ARGV[2], 'GT')
end
return 1`;

/**
 * Redis adapter. Every API instance shares it. Errors are logged and treated as
 * a miss: the request falls through to Postgres.
 */
export class RedisCacheStore extends CacheStore {
  private readonly logger = new Logger(RedisCacheStore.name);
  private readonly redis: Redis;

  constructor(url: string) {
    super();
    this.redis = new Redis(url, {
      lazyConnect: false,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      commandTimeout: COMMAND_TIMEOUT_MS,
      retryStrategy: (attempt) => Math.min(attempt * 500, 10_000),
    });
    this.redis.on('error', (error: Error) => this.logger.warn(`Redis: ${error.message}`));
  }

  async get<T>(key: string): Promise<T | undefined> {
    try {
      const raw = await this.redis.get(key);
      return raw === null ? undefined : (JSON.parse(raw) as T);
    } catch (error) {
      this.warn('read', error);
      return undefined;
    }
  }

  override async fill(key: string, options: CacheWriteOptions, read: () => unknown): Promise<unknown> {
    const { tags } = options;
    let versions: unknown;
    try {
      versions = await this.redis.eval(SNAPSHOT_SCRIPT, tags.length, ...tags, randomUUID());
    } catch (error) {
      this.warn('snapshot', error);
      return read();
    }
    const value: unknown = await read();
    const snapshot = Array.isArray(versions) && versions.length === tags.length && versions.every((v) => typeof v === 'string');
    // The write script refuses when a tag's version moved during the read.
    const stored = snapshot && (await this.write(key, value, options, versions as string[]));
    cacheFills.inc({ result: stored ? 'stored' : 'skipped' });
    return value;
  }

  async set(key: string, value: unknown, options: CacheWriteOptions): Promise<void> {
    await this.write(key, value, options, []);
  }

  private async write(key: string, value: unknown, { ttlSeconds, tags }: CacheWriteOptions, versions: string[]): Promise<boolean> {
    if (value === undefined) return false;
    try {
      return (await this.redis.eval(WRITE_SCRIPT, tags.length + 1, key, ...tags, JSON.stringify(value), ttlSeconds, ...versions)) === 1;
    } catch (error) {
      this.warn('write', error);
      return false;
    }
  }

  protected async dropTags(tags: readonly string[]): Promise<void> {
    if (tags.length === 0) return;
    try {
      await this.redis.eval(INVALIDATE_SCRIPT, tags.length, ...tags);
    } catch (error) {
      // Entries expire on their own; log loudly because readers may see stale data until then.
      cacheErrors.inc({ operation: 'invalidate' });
      this.logger.error(`Cache invalidation failed for ${tags.length} tag(s): ${error instanceof Error ? error.message : 'unknown error'}`);
    }
  }

  async isHealthy(): Promise<boolean> {
    try {
      return (await this.redis.ping()) === 'PONG';
    } catch {
      return false;
    }
  }

  async close(): Promise<void> {
    await this.redis.quit().catch(() => undefined);
  }

  private warn(operation: 'read' | 'snapshot' | 'write', error: unknown): void {
    cacheErrors.inc({ operation });
    this.logger.warn(`Cache ${operation} skipped: ${error instanceof Error ? error.message : 'unknown error'}`);
  }
}
