/** Longest a session check waits for an unfinished swap, so a lost request can't hold it up. */
const MAX_WAIT_MS = 5_000;

const pending = new Set<Promise<unknown>>();

/**
 * Two-step sign-in changes (enable, confirm a code, disable) give the browser a new session and
 * delete the old one. Their requests are tracked so a session check can wait for the new cookie.
 */
export function trackSessionSwap<T>(url: string, request: Promise<T>): Promise<T> {
  if (!new URL(url, 'http://localhost').pathname.includes('/two-factor/')) return request;
  pending.add(request);
  const settle = () => pending.delete(request);
  request.then(settle, settle);
  return request;
}

/** Resolves once no session swap is in flight (or after MAX_WAIT_MS). */
export async function sessionSwapsSettled(): Promise<void> {
  if (pending.size === 0) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([Promise.allSettled([...pending]), new Promise((resolve) => (timer = setTimeout(resolve, MAX_WAIT_MS)))]);
  clearTimeout(timer);
}
