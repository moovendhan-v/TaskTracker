import { Injectable } from '@nestjs/common';
import { TransactionalManager } from '../../../core/database/transactional-manager.js';
import { PlatformSettingsRepository, type StoredSetting } from '../domain/platform-settings.repository.js';

/** Platform-scoped access to platform_setting; the table's RLS allows nothing else. */
@Injectable()
export class TypeOrmPlatformSettingsRepository extends PlatformSettingsRepository {
  constructor(private readonly tx: TransactionalManager) {
    super();
  }

  getAll(): Promise<StoredSetting[]> {
    return this.tx.runInScope({ kind: 'platform' }, async () => {
      const rows = (await this.tx.manager.query('SELECT key, value FROM platform_setting')) as StoredSetting[];
      return rows;
    });
  }

  upsertMany(entries: StoredSetting[], updatedBy: string): Promise<void> {
    if (entries.length === 0) return Promise.resolve();
    return this.tx.runInScope({ kind: 'platform' }, async () => {
      for (const entry of entries) {
        await this.tx.manager.query(
          `INSERT INTO platform_setting (key, value, updated_by, updated_at) VALUES ($1, $2, $3, now())
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
          [entry.key, entry.value, updatedBy],
        );
      }
    });
  }

  deleteMany(keys: string[]): Promise<void> {
    if (keys.length === 0) return Promise.resolve();
    return this.tx.runInScope({ kind: 'platform' }, async () => {
      await this.tx.manager.query('DELETE FROM platform_setting WHERE key = ANY($1)', [keys]);
    });
  }
}
