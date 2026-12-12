import { Inject, Injectable, Logger } from '@nestjs/common';
import { ENV } from '../../../config/config.module.js';
import type { Env } from '../../../config/env.schema.js';
import { AuditLogger } from '../../../core/audit/audit-logger.port.js';
import { RuntimeSettings } from '../../../core/config/runtime-settings.port.js';
import { SecretBox } from '../../../core/crypto/secret-box.js';
import { DomainError } from '../../../core/domain/domain-error.js';
import type { Actor } from '../../../core/http/types/authenticated-request.js';
import { SETTINGS_CATALOG, settingDef, type SettingDef } from '../domain/platform-setting.catalog.js';
import { PlatformSettingsRepository, type StoredSetting } from '../domain/platform-settings.repository.js';

/** One catalog entry as the admin console sees it. Secret values are never included. */
export interface SettingView extends SettingDef {
  /** Where the effective value comes from. */
  source: 'database' | 'environment' | 'unset';
  isSet: boolean;
  /** The current value for non-secret settings; always null for secrets. */
  value: string | null;
}

export interface SettingChange {
  key: string;
  /** An empty value clears the database override, falling back to the environment. */
  value: string;
}

/**
 * Reads and writes the platform-wide runtime settings. Database values override the environment,
 * so an operator can configure email or the CAPTCHA from the admin console without editing env or
 * restarting. Secret values are sealed at rest and decrypted only in memory here.
 */
@Injectable()
export class PlatformSettingsService extends RuntimeSettings {
  private readonly logger = new Logger('PlatformSettings');
  /** Decrypted effective overrides, cached until the next write. */
  private cache: Map<string, string> | null = null;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly repository: PlatformSettingsRepository,
    private readonly secretBox: SecretBox,
    private readonly auditLogger: AuditLogger,
  ) {
    super();
  }

  /** The live value for a catalog key: the database override if set, otherwise the environment. */
  async effective(key: string): Promise<string | undefined> {
    const overrides = await this.load();
    if (overrides.has(key)) return overrides.get(key);
    return this.envValue(key);
  }

  /** Every catalog entry with whether it's set and, for non-secrets, its value — for the admin UI. */
  async list(): Promise<SettingView[]> {
    const overrides = await this.load();
    return SETTINGS_CATALOG.map((def) => {
      const fromDb = overrides.has(def.key);
      const envValue = this.envValue(def.key);
      const source: SettingView['source'] = fromDb ? 'database' : envValue !== undefined ? 'environment' : 'unset';
      const effective = fromDb ? overrides.get(def.key) ?? null : envValue ?? null;
      return { ...def, source, isSet: fromDb || envValue !== undefined, value: def.secret ? null : effective };
    });
  }

  /** Writes a batch of changes. Unknown keys are rejected; an empty value clears the override. */
  async update(actor: Actor, changes: readonly SettingChange[]): Promise<void> {
    const toUpsert: StoredSetting[] = [];
    const toDelete: string[] = [];
    const changedKeys: string[] = [];

    for (const change of changes) {
      const def = settingDef(change.key);
      if (!def) throw DomainError.invalid(`Unknown setting: ${change.key}`);
      const value = change.value.trim();
      changedKeys.push(change.key);
      if (value === '') {
        toDelete.push(change.key);
      } else {
        toUpsert.push({ key: change.key, value: def.secret ? this.secretBox.seal(value) : value });
      }
    }
    if (changedKeys.length === 0) return;

    await this.repository.upsertMany(toUpsert, actor.userId);
    await this.repository.deleteMany(toDelete);
    this.cache = null; // next read reloads, so live consumers pick up the change with no restart.
    // Record the keys only — never the values, which may be secret.
    await this.auditLogger.record(actor, { action: 'platform.settings.update', targetType: 'platform_settings', metadata: { keys: changedKeys } });
  }

  private async load(): Promise<Map<string, string>> {
    if (this.cache) return this.cache;
    const map = new Map<string, string>();
    for (const row of await this.repository.getAll()) {
      const def = settingDef(row.key);
      if (!def) continue; // a retired key still in the table: ignore it.
      try {
        map.set(row.key, def.secret ? this.secretBox.open(row.value) : row.value);
      } catch {
        // A value sealed with a different BETTER_AUTH_SECRET can't be read; fall back to env rather than crash.
        this.logger.error(`Could not decrypt platform setting "${row.key}"; falling back to the environment`);
      }
    }
    this.cache = map;
    return map;
  }

  private envValue(key: string): string | undefined {
    const value = (this.env as Record<string, unknown>)[key];
    return typeof value === 'string' && value !== '' ? value : undefined;
  }
}
