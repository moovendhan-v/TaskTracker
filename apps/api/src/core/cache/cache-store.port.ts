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
  /** How many times each tag was invalidated on this instance. Only ever goes up. */
  private readonly generations = new Map<string, number>();

  abstract get<T>(key: string): Promise<T | undefined>;
  abstract set(key: string, value: unknown, options: CacheWriteOptions): Promise<void>;
  /** Do not cache a database read that overlapped an invalidation. */
  async fill(key: string, options: CacheWriteOptions, read: () => unknown): Promise<unknown> {
    const before = this.generation(options.tags);
    const value: unknown = await read();
    if (this.generation(options.tags) === before) await this.set(key, value, options);
    return value;
  }

  abstract isHealthy(): Promise<boolean>;
  /** Drops every entry filed under any of `tags`. */
  protected abstract dropTags(tags: readonly string[]): Promise<void>;

  async invalidateTags(tags: readonly string[]): Promise<void> {
    for (const tag of tags) this.generations.set(tag, (this.generations.get(tag) ?? 0) + 1);
    await this.dropTags(tags);
  }

  /**
   * A stamp that changes whenever any of `tags` is invalidated on this instance
   * (changes on other instances arrive here too, through the realtime stream).
   * Take it before a read and compare it before caching the result: if it moved,
   * the read may have seen data from before the change, so don't cache it.
   */
  generation(tags: readonly string[]): number {
    let sum = 0;
    for (const tag of tags) sum += this.generations.get(tag) ?? 0;
    return sum;
  }
}
