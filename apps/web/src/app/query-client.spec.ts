import { QueryObserver } from '@tanstack/react-query';
import { GraphQLRequestError } from '@taskflow/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getErrorMessage } from '@/lib/errors';
import { createQueryClient, UNSEEN_ERROR_DELAY_MS } from './query-client';

const notifyError = vi.hoisted(() => vi.fn());
vi.mock('@/components/kit/notify', () => ({ notify: { error: notifyError } }));
const confirmSignedIn = vi.hoisted(() => vi.fn<() => Promise<boolean>>());
vi.mock('@/core/auth/session', () => ({ confirmSignedIn }));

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

describe('a "signed out" answer', () => {
  const signedOut = () => new GraphQLRequestError([{ message: 'Sign in again', extensions: { code: 'UNAUTHENTICATED' } }], 200);
  const assign = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    notifyError.mockClear();
    confirmSignedIn.mockReset();
    assign.mockClear();
    vi.stubGlobal('location', { pathname: '/app', assign });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function failQuery(client = createQueryClient(), queryFn = vi.fn(() => Promise.reject(signedOut()))) {
    await client.fetchQuery({ queryKey: ['inbox'], queryFn, retry: false }).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(0);
    return { client, queryFn };
  }

  it('sends you to sign in when the session really ended', async () => {
    confirmSignedIn.mockResolvedValue(false);
    await failQuery();
    expect(assign).toHaveBeenCalledWith('/sign-in');
  });

  it('keeps you on the page and fetches again when the session was only swapped', async () => {
    confirmSignedIn.mockResolvedValue(true);
    const client = createQueryClient();
    const queryFn = vi.fn().mockRejectedValueOnce(signedOut()).mockResolvedValue(['item']);
    // Subscribed, as a screen showing the query would be.
    const observer = new QueryObserver(client, { queryKey: ['inbox'], queryFn, retry: false });
    const unsubscribe = observer.subscribe(() => undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(assign).not.toHaveBeenCalled();
    expect(queryFn).toHaveBeenCalledTimes(2);
    expect(observer.getCurrentResult().data).toEqual(['item']);
    unsubscribe();
  });

  it('signs you in again when the same query is turned away twice in a row', async () => {
    confirmSignedIn.mockResolvedValue(true);
    const { client, queryFn } = await failQuery();
    await failQuery(client, queryFn);
    expect(assign).toHaveBeenCalledWith('/sign-in');
  });

  it('reports a failed change as usual when you are still signed in', async () => {
    confirmSignedIn.mockResolvedValue(true);
    const client = createQueryClient();
    const mutation = client.getMutationCache().build(client, { mutationFn: () => Promise.reject(signedOut()) });
    await mutation.execute(undefined).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(UNSEEN_ERROR_DELAY_MS);
    expect(assign).not.toHaveBeenCalled();
    expect(notifyError).toHaveBeenCalledTimes(1);
  });
});
