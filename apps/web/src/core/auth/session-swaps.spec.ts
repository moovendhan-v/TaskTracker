import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionSwapsSettled, trackSessionSwap } from './session-swaps';

describe('session swaps', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function deferred() {
    let resolve!: (value: string) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<string>((res, rej) => ((resolve = res), (reject = rej)));
    return { promise, resolve, reject };
  }

  it('waits for a two-step change in flight before a session check', async () => {
    const disable = deferred();
    void trackSessionSwap('/api/auth/two-factor/disable', disable.promise);
    let settled = false;
    void sessionSwapsSettled().then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(100);
    expect(settled).toBe(false);
    disable.resolve('ok');
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(true);
  });

  it('counts a failed request as finished', async () => {
    const enable = deferred();
    void trackSessionSwap('http://localhost:5174/api/auth/two-factor/enable', enable.promise).catch(() => undefined);
    enable.reject(new Error('offline'));
    await vi.advanceTimersByTimeAsync(0);
    await expect(sessionSwapsSettled()).resolves.toBeUndefined();
  });

  it('ignores other auth requests', async () => {
    void trackSessionSwap('/api/auth/get-session', new Promise(() => undefined));
    await expect(sessionSwapsSettled()).resolves.toBeUndefined();
  });

  it('stops waiting for a request that never answers', async () => {
    void trackSessionSwap('/api/auth/two-factor/verify-totp', new Promise(() => undefined));
    let settled = false;
    void sessionSwapsSettled().then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(settled).toBe(true);
  });
});
