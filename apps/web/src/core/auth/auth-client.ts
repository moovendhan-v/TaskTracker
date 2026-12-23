import { passkeyClient } from '@better-auth/passkey/client';
import { twoFactorClient } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';
import { trackSessionSwap } from './session-swaps';

// Two-factor and passkeys (A4). Two-factor: sign-in answers "a code is needed" instead of redirecting; the sign-in hook routes to /two-factor.
export const authClient = createAuthClient({
  basePath: '/api/auth',
  plugins: [twoFactorClient(), passkeyClient()],
  fetchOptions: { customFetchImpl: (input, init) => trackSessionSwap(input instanceof Request ? input.url : String(input), fetch(input, init)) },
});

/** Header Better Auth's captcha plugin reads the Turnstile token from. */
export const CAPTCHA_HEADER = 'x-captcha-response';

/** Header carrying the invitation link's token on sign-up (A5: accounts are invite-only). */
export const INVITATION_HEADER = 'x-invitation-token';

export function captchaHeaders(token: string | null): Record<string, string> {
  return token ? { [CAPTCHA_HEADER]: token } : {};
}
