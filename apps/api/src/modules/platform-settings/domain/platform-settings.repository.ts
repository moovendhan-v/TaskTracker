/** A row in platform_setting. `value` is already sealed when the setting is a secret. */
export interface StoredSetting {
  key: string;
  value: string;
}

/** Storage for platform-wide runtime settings. All access runs under the platform scope. */
export abstract class PlatformSettingsRepository {
  abstract getAll(): Promise<StoredSetting[]>;
  abstract upsertMany(entries: StoredSetting[], updatedBy: string): Promise<void>;
  abstract deleteMany(keys: string[]): Promise<void>;
}
