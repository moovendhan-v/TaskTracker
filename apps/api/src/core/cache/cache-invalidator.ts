import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { TransactionalManager } from '../database/transactional-manager.js';
import { EventBus } from '../events/event-bus.port.js';
import { EventStream } from '../realtime/event-stream.js';
import { entityTag, type CacheTopic } from './cache-keys.js';
import { CacheStore } from './cache-store.port.js';

/**
 * Changes to one entity type that also change what is cached for others. A new
 * role permission, for example, changes what every member may do.
 */
const ALSO_INVALIDATES: Partial<Record<CacheTopic, readonly CacheTopic[]>> = {
  role: ['member', 'access'],
  member: ['access'],
  policy: ['access', 'member'],
  workspace: ['access'],
  space: ['list', 'task', 'status'],
  list: ['task'],
  folder: ['list'],
  status: ['task'],
  custom_field: ['task', 'space'],
  time_entry: ['task'],
  sprint: ['task'],
  employee: ['member'],
};

export function tagsForChange(workspaceId: string, entityType: CacheTopic): string[] {
  return [entityType, ...(ALSO_INVALIDATES[entityType] ?? [])].map((entity) => entityTag(workspaceId, entity));
}

/**
 * Drops cached reads when their data changes. On the in-process EventBus it drops
 * them at once, so the instance making the change stops serving the old value,
 * and again right after the commit, before the change's response goes out, so a
 * read that ran alongside the change and cached the old rows is cleared before
 * anyone can act on the response. The post-commit realtime stream reaches every
 * instance and does the same for changes made elsewhere.
 */
@Injectable()
export class CacheInvalidator implements OnModuleInit, OnModuleDestroy {
  private unlisten: (() => void) | null = null;

  constructor(
    private readonly cache: CacheStore,
    private readonly eventBus: EventBus,
    private readonly stream: EventStream,
    private readonly transactional: TransactionalManager,
  ) {}

  onModuleInit(): void {
    this.eventBus.subscribe(async (event) => {
      const tags = tagsForChange(event.workspaceId, event.entityType);
      await this.cache.invalidateTags(tags);
      if (this.transactional.inTransaction) await this.transactional.afterCommit(() => this.cache.invalidateTags(tags));
    });
    this.unlisten = this.stream.listen((event) => void this.cache.invalidateTags(tagsForChange(event.workspaceId, event.entityType)));
  }

  onModuleDestroy(): void {
    this.unlisten?.();
  }
}
