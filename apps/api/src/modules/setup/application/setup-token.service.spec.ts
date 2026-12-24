import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SetupTokenService } from './setup-token.service.js';

/** Reveal the token and read it back from the one line the service logs. */
function revealedToken(service: SetupTokenService): string {
  const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  service.reveal();
  const message = warn.mock.calls.map((call) => String(call[0])).join('\n');
  warn.mockRestore();
  return message.trim().split(/\s+/).at(-1) ?? '';
}

afterEach(() => vi.restoreAllMocks());

describe('SetupTokenService', () => {
  it('verifies the revealed token and rejects everything else', () => {
    const service = new SetupTokenService();
    const token = revealedToken(service);

    expect(token.length).toBeGreaterThan(20);
    expect(service.verify(token)).toBe(true);
    expect(service.verify(`${token}x`)).toBe(false);
    expect(service.verify('')).toBe(false);
    expect(service.verify('not-the-token')).toBe(false);
  });

  it('reveals the token once and keeps it stable', () => {
    const service = new SetupTokenService();
    const first = revealedToken(service);
    const second = revealedToken(service);
    expect(second).toBe('');
    expect(service.verify(first)).toBe(true);
  });

  it('rejects any token after it is cleared', () => {
    const service = new SetupTokenService();
    const token = revealedToken(service);
    service.clear();
    expect(service.verify(token)).toBe(false);
  });

  it('verifies as false before any token is revealed', () => {
    expect(new SetupTokenService().verify('anything')).toBe(false);
  });

  describe('with several API processes (CLUSTER_SETUP_TOKEN)', () => {
    const shared = 'shared-token-from-the-primary-process-0123456789';

    it('accepts the shared token even where this process never showed setup', () => {
      const service = new SetupTokenService({ CLUSTER_SETUP_TOKEN: shared });
      expect(service.verify(shared)).toBe(true);
      expect(service.verify('something-else')).toBe(false);
    });

    it('logs the shared token when it reveals, so every process prints the same one', () => {
      expect(revealedToken(new SetupTokenService({ CLUSTER_SETUP_TOKEN: shared }))).toBe(shared);
    });

    it('rejects the shared token once setup is done here', () => {
      const service = new SetupTokenService({ CLUSTER_SETUP_TOKEN: shared });
      service.clear();
      expect(service.verify(shared)).toBe(false);
    });
  });
});
