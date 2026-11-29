import { TransactionalManager } from '../database/transactional-manager.js';
import { lookupProvider } from '../runtime/decorator-runtime.js';
import { wrapMethod } from '../runtime/method-decorator.js';
import { cacheKey, entityTag, spaceLimitsKey, userTag, type CacheTopic } from './cache-keys.js';
import { CacheStore } from './cache-store.port.js';

const DEFAULT_TTL_SECONDS = 300;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface CachedOptions {
  /** Entity types the result is built from. Any change to one of them in the workspace drops the entry. */
  entities: readonly CacheTopic[];
  /**
   * For data that belongs to one user rather than a workspace (preferences):
   * picks the user id from the arguments. The entry is filed under that user's
   * tag; methods that change it use @EvictsUserCache.
   */
  user?: (...args: never[]) => unknown;
  /** Picks the workspace id from the arguments. Defaults to the first argument. */
  workspace?: (...args: never[]) => unknown;
  /**
   * The result is the same for every member who may call the method. Leave this off
   * (the default) when row-level security or the caller changes what comes back:
   * the entry is then kept per user.
   */
  shared?: boolean;
  ttlSeconds?: number;
}

/**
 * Caches an async read in the shared cache, keyed by workspace, method and
 * arguments. Entries are dropped when a domain event reports a change to one of
 * `entities` in that workspace (see CacheInvalidator), and expire after the TTL
 * in any case. Mutations always bypass the cache, and a read that overlaps an
 * invalidation isn't cached. Use only on methods that return
 * plain JSON (response DTOs), never domain entities.
 */
export function Cached(options: CachedOptions): MethodDecorator {
  const ttlSeconds = options.ttlSeconds ?? DEFAULT_TTL_SECONDS;
  const pickWorkspace = (options.workspace ?? ((first: unknown) => first)) as (...args: unknown[]) => unknown;

  return wrapMethod((original, name) =>
    async function cached(this: unknown, ...args: unknown[]) {
      const cache = lookupProvider(CacheStore);
      const transactional = lookupProvider(TransactionalManager);

      if (options.user) {
        const userId = (options.user as (...values: unknown[]) => unknown)(...args);
        if (!cache || !transactional?.cacheable || typeof userId !== 'string' || !userId) return original.apply(this, args);
        const key = cacheKey(`user:${userId}`, name, args);
        const hit = await cache.get<unknown>(key);
        if (hit !== undefined) return hit;
        return readThrough(cache, key, ttlSeconds, [userTag(userId)], () => original.apply(this, args));
      }

      const workspaceId = pickWorkspace(...args);
      if (!cache || !transactional?.cacheable || typeof workspaceId !== 'string' || !UUID.test(workspaceId)) {
        return original.apply(this, args);
      }

      let scope = `ws:${workspaceId}`;
      // Space limits change what row-level security returns, so callers with different limits never share an entry.
      const limits = spaceLimitsKey(transactional.scope);
      if (limits) scope += `:sl:${limits}`;
      if (!options.shared) {
        const userId = transactional.scope?.kind === 'workspace' ? transactional.scope.userId : null;
        if (!userId) return original.apply(this, args);
        scope += `:u:${userId}`;
      }

      const key = cacheKey(scope, name, args);
      const hit = await cache.get<unknown>(key);
      if (hit !== undefined) return hit;
      const tags = options.entities.map((entity) => entityTag(workspaceId, entity));
      return readThrough(cache, key, ttlSeconds, tags, () => original.apply(this, args));
    },
  );
}

/**
 * Reads from the database and caches the result, unless one of its tags was
 * invalidated while the read ran: a read that overlaps a change may have seen the
 * rows from before it commits, and caching that would serve the old data after
 * the change's own response (the post-commit invalidation having already run).
 */
async function readThrough(cache: CacheStore, key: string, ttlSeconds: number, tags: readonly string[], read: () => unknown): Promise<unknown> {
  const before = cache.generation(tags);
  const value: unknown = await read();
  if (cache.generation(tags) === before) await cache.set(key, value, { ttlSeconds, tags });
  return value;
}
