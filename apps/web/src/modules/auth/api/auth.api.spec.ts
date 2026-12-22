import { beforeEach, describe, expect, it, vi } from 'vitest';
import { authApi } from './auth.api';

const client = vi.hoisted(() => ({
  signIn: { email: vi.fn(), passkey: vi.fn() },
  passkey: { addPasskey: vi.fn() },
}));
vi.mock('@/core/auth/auth-client', () => ({ authClient: client, captchaHeaders: () => ({}), INVITATION_HEADER: 'x-invitation' }));

const failWith = (code: string, message: string) => ({ data: null, error: { code, message, status: 400, statusText: 'Bad Request' } });

describe('auth error messages', () => {
  beforeEach(() => vi.clearAllMocks());

  it('says what to do instead of "Missing CAPTCHA response"', async () => {
    client.signIn.email.mockResolvedValue(failWith('MISSING_RESPONSE', 'Missing CAPTCHA response'));
    await expect(authApi.signIn({ email: 'a@example.com', password: 'x' }, null)).rejects.toThrow('Please complete the human check');
  });

  it('keeps messages that are already sentences', async () => {
    client.signIn.email.mockResolvedValue(failWith('INVALID_EMAIL_OR_PASSWORD', 'Invalid email or password'));
    await expect(authApi.signIn({ email: 'a@example.com', password: 'x' }, null)).rejects.toThrow('Invalid email or password');
  });

  it('treats closing the passkey prompt as a choice, not an error', async () => {
    client.signIn.passkey.mockResolvedValue(failWith('AUTH_CANCELLED', 'Auth cancelled'));
    await expect(authApi.signInWithPasskey()).resolves.toBeNull();
    client.passkey.addPasskey.mockResolvedValue(failWith('AUTH_CANCELLED', 'Auth cancelled'));
    await expect(authApi.addPasskey('Laptop')).resolves.toBe(false);
  });
});
