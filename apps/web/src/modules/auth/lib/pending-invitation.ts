/**
 * A5: the invitation link a visitor opened, kept for this tab while they sign in or create their
 * account (GitHub and the two-step code leave the page), so they land back on it to accept.
 */
const KEY = 'taskflow.pending-invitation';
export const INVITATION_TOKEN = /^[A-Za-z0-9_-]{20,100}$/;

export function rememberInvitation(token: string): void {
  if (!INVITATION_TOKEN.test(token)) return;
  try {
    sessionStorage.setItem(KEY, token);
  } catch {
    // Storage blocked: the person opens the link again after signing in.
  }
}

export function pendingInvitation(): string | null {
  try {
    const token = sessionStorage.getItem(KEY);
    return token && INVITATION_TOKEN.test(token) ? token : null;
  } catch {
    return null;
  }
}

export function forgetInvitation(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}
