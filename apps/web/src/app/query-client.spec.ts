import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getErrorMessage } from '@/lib/errors';
import { createQueryClient, UNSEEN_ERROR_DELAY_MS } from './query-client';

const notifyError = vi.hoisted(() => vi.fn());
vi.mock('@/components/kit/notify', () => ({ notify: { error: notifyError } }));

const failing = () => Promise.reject(new Error('The server said no'));

describe('failed changes are never silent', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    notifyError.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  async function run(options: { onError?: () => void; handle?: (error: unknown) => void }) {
    const client = createQueryClient();
    const mutation = client.getMutationCache().build(client, { mutationFn: failing, onError: options.onError });
    await mutation.execute(undefined).catch((error: unknown) => options.handle?.(error));
    await vi.advanceTimersByTimeAsync(UNSEEN_ERROR_DELAY_MS);
  }

  it('shows the error toast when nothing else reported the failure', async () => {
    await run({});
    expect(notifyError).toHaveBeenCalledTimes(1);
  });

  it('stays quiet when the screen already showed the message', async () => {
    await run({ handle: (error) => getErrorMessage(error) });
    expect(notifyError).not.toHaveBeenCalled();
  });

  it('leaves mutations with their own error handler alone', async () => {
    await run({ onError: () => undefined });
    expect(notifyError).not.toHaveBeenCalled();
  });
});
