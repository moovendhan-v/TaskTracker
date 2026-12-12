import { describe, expect, it, vi } from 'vitest';
import type { Env } from '../../../config/env.schema.js';
import { AuditLogger } from '../../../core/audit/audit-logger.port.js';
import { SecretBox } from '../../../core/crypto/secret-box.js';
import type { Actor } from '../../../core/http/types/authenticated-request.js';
import { PlatformSettingsRepository, type StoredSetting } from '../domain/platform-settings.repository.js';
import { PlatformSettingsService } from './platform-settings.service.js';

const ACTOR: Actor = { userId: 'admin-1', platformRole: 'SUPER_ADMIN', ip: null };

class FakeRepo extends PlatformSettingsRepository {
  rows = new Map<string, string>();
  getAll(): Promise<StoredSetting[]> {
    return Promise.resolve([...this.rows].map(([key, value]) => ({ key, value })));
  }
  upsertMany(entries: StoredSetting[]): Promise<void> {
    for (const e of entries) this.rows.set(e.key, e.value);
    return Promise.resolve();
  }
  deleteMany(keys: string[]): Promise<void> {
    for (const k of keys) this.rows.delete(k);
    return Promise.resolve();
  }
}

function build(env: Partial<Env> = {}) {
  const repo = new FakeRepo();
  const secretBox = new SecretBox({ BETTER_AUTH_SECRET: 'x'.repeat(40) } as Env);
  const audit = { record: vi.fn().mockResolvedValue(undefined) } as unknown as AuditLogger;
  const service = new PlatformSettingsService({ ...env } as Env, repo, secretBox, audit);
  return { service, repo, secretBox, audit };
}

describe('PlatformSettingsService', () => {
  it('falls back to the environment and never returns a secret value', async () => {
    const { service } = build({ MAIL_FROM: 'TaskFlow <no-reply@example.com>', TURNSTILE_SECRET_KEY: 'env-secret' } as Partial<Env>);
    const list = await service.list();
    const mailFrom = list.find((s) => s.key === 'MAIL_FROM')!;
    const secret = list.find((s) => s.key === 'TURNSTILE_SECRET_KEY')!;
    expect(mailFrom).toMatchObject({ source: 'environment', isSet: true, value: 'TaskFlow <no-reply@example.com>' });
    expect(secret).toMatchObject({ source: 'environment', isSet: true, secret: true, value: null });
    expect(await service.effective('TURNSTILE_SECRET_KEY')).toBe('env-secret');
  });

  it('seals secret values at rest and a database override wins over the environment', async () => {
    const { service, repo } = build({ SMTP_URL: 'smtp://env' } as Partial<Env>);
    await service.update(ACTOR, [{ key: 'SMTP_URL', value: 'smtps://user:pass@smtp.example.com:465' }]);
    // Stored sealed, not in plaintext.
    expect(repo.rows.get('SMTP_URL')).not.toContain('smtp.example.com');
    expect(repo.rows.get('SMTP_URL')).toMatch(/^v1\./);
    // Effective value is the decrypted override, not the env fallback.
    expect(await service.effective('SMTP_URL')).toBe('smtps://user:pass@smtp.example.com:465');
  });

  it('stores a non-secret value as plaintext', async () => {
    const { service, repo } = build();
    await service.update(ACTOR, [{ key: 'MAIL_FROM', value: 'Ops <ops@example.com>' }]);
    expect(repo.rows.get('MAIL_FROM')).toBe('Ops <ops@example.com>');
  });

  it('clears an override when given an empty value, falling back to the environment', async () => {
    const { service, repo } = build({ MAIL_FROM: 'env@example.com' } as Partial<Env>);
    await service.update(ACTOR, [{ key: 'MAIL_FROM', value: 'db@example.com' }]);
    await service.update(ACTOR, [{ key: 'MAIL_FROM', value: '   ' }]);
    expect(repo.rows.has('MAIL_FROM')).toBe(false);
    expect(await service.effective('MAIL_FROM')).toBe('env@example.com');
  });

  it('rejects an unknown key', async () => {
    const { service } = build();
    await expect(service.update(ACTOR, [{ key: 'DATABASE_URL', value: 'postgres://evil' }])).rejects.toThrow(/Unknown setting/);
  });

  it('audits the changed keys but not their values', async () => {
    const { service, audit } = build();
    await service.update(ACTOR, [{ key: 'TURNSTILE_SECRET_KEY', value: 'super-secret' }]);
    expect(audit.record).toHaveBeenCalledWith(ACTOR, expect.objectContaining({ action: 'platform.settings.update', metadata: { keys: ['TURNSTILE_SECRET_KEY'] } }));
    const call = (audit.record as unknown as { mock: { calls: unknown[][] } }).mock.calls[0];
    expect(JSON.stringify(call)).not.toContain('super-secret');
  });
});
