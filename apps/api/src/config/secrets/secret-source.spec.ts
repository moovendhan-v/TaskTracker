import { describe, expect, it, vi } from 'vitest';
import { resolveSecrets } from './secret-source.js';

describe('resolveSecrets', () => {
  it('returns the source untouched under the default env driver', () => {
    const source = { BETTER_AUTH_SECRET: 'inline', BETTER_AUTH_SECRET_FILE: '/run/secrets/auth' };
    const read = vi.fn();
    const resolved = resolveSecrets(source, { readFile: read });
    expect(resolved).toBe(source);
    expect(read).not.toHaveBeenCalled();
  });

  it('reads each FOO from its FOO_FILE under the file driver', () => {
    const resolved = resolveSecrets(
      { SECRETS_DRIVER: 'file', DATABASE_URL_FILE: '/run/secrets/db', BETTER_AUTH_SECRET_FILE: '/run/secrets/auth' },
      { readFile: (path) => (path === '/run/secrets/db' ? 'postgres://x' : 'a-very-long-secret-value') },
    );
    expect(resolved.DATABASE_URL).toBe('postgres://x');
    expect(resolved.BETTER_AUTH_SECRET).toBe('a-very-long-secret-value');
  });

  it('drops the *_FILE key and lets the file win over an inline value', () => {
    const resolved = resolveSecrets({ SECRETS_DRIVER: 'file', TOKEN: 'inline', TOKEN_FILE: '/run/secrets/token' }, { readFile: () => 'from-file' });
    expect(resolved.TOKEN).toBe('from-file');
    expect(resolved.TOKEN_FILE).toBeUndefined();
  });

  it('strips a single trailing newline the file may carry', () => {
    const resolved = resolveSecrets({ SECRETS_DRIVER: 'file', TOKEN_FILE: '/run/secrets/token' }, { readFile: () => 'secret\n' });
    expect(resolved.TOKEN).toBe('secret');
  });

  it('leaves plain variables (no companion file) alone under the file driver', () => {
    const resolved = resolveSecrets({ SECRETS_DRIVER: 'file', BETTER_AUTH_URL: 'https://app.example.com' }, { readFile: () => 'x' });
    expect(resolved.BETTER_AUTH_URL).toBe('https://app.example.com');
  });

  it('does not mutate the source object', () => {
    const source = { SECRETS_DRIVER: 'file', TOKEN_FILE: '/run/secrets/token' };
    resolveSecrets(source, { readFile: () => 'secret' });
    expect(source).toEqual({ SECRETS_DRIVER: 'file', TOKEN_FILE: '/run/secrets/token' });
  });

  it('fails closed when a referenced secret file cannot be read', () => {
    expect(() =>
      resolveSecrets(
        { SECRETS_DRIVER: 'file', TOKEN_FILE: '/run/secrets/missing' },
        {
          readFile: () => {
            throw new Error('ENOENT');
          },
        },
      ),
    ).toThrow(/Could not read secret file/);
  });

  it('rejects an unknown driver', () => {
    expect(() => resolveSecrets({ SECRETS_DRIVER: 'vault' })).toThrow(/Invalid SECRETS_DRIVER/);
  });
});
