import { cacheFills, cacheInvalidatedTags } from './cache.metrics.js';

export interface CacheWriteOptions {
  ttlSeconds: number;
  /** Tags the entry is filed under; invalidating any of them drops it. */
  tags: readonly string[];
}

/**
 * Port for a shared cache. Adapters treat their own failures as a miss, so a
 * cache outage slows the API down but never breaks it or serves wrong data.
 */
export abstract class CacheStore {
  private static readonly MAX_GENERATIONS = 10_000;
  private sequence = 0;
  private generationFloor = 0;
  private readonly generations = new Map<string, number>();

  abstract get<T>(key: string): Promise<T | undefined>;
  abstract set(key: string, value: unknown, options: CacheWriteOptions): Promise<void>;
  /** Do not cache a database read that overlapped an invalidation. */
  async fill(key: string, options: CacheWriteOptions, read: () => unknown): Promise<unknown> {
    const before = this.generation(options.tags);
    const value: unknown = await read();
    const fresh = this.generation(options.tags) === before;
    cacheFills.inc({ result: fresh ? 'stored' : 'skipped' });
    if (fresh) await this.set(key, value, options);
    return value;
  }

  abstract isHealthy(): Promise<boolean>;
  /** Drops every entry filed under any of `tags`. */
  protected abstract dropTags(tags: readonly string[]): Promise<void>;

  async invalidateTags(tags: readonly string[]): Promise<void> {
    for (const tag of tags) {
      if (this.generations.size >= CacheStore.MAX_GENERATIONS) {
        // Forget old tags without allowing a read started before the reset to repopulate stale data.
        this.generationFloor = ++this.sequence;
        this.generations.clear();
      }
      this.generations.set(tag, ++this.sequence);
    }
    cacheInvalidatedTags.inc(tags.length);
    await this.dropTags(tags);
  }

  /**
   * A stamp that changes whenever any of `tags` is invalidated on this instance
   * (changes on other instances arrive here too, through the realtime stream).
   * Take it before a read and compare it before caching the result: if it moved,
   * the read may have seen data from before the change, so don't cache it.
   */
  generation(tags: readonly string[]): number {
    let latest = this.generationFloor;
    for (const tag of tags) latest = Math.max(latest, this.generations.get(tag) ?? 0);
    return latest;
  }
}
