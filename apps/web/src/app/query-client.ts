import { MutationCache, QueryCache, QueryClient, type Mutation } from '@tanstack/react-query';
import { notify } from '@/components/kit/notify';
import { isClientError, isUnauthenticated, wasPresented } from '@/lib/errors';

const PUBLIC_PATHS = ['/sign-in', '/sign-up', '/forgot-password', '/reset-password'];

/**
 * How long a failed change waits for its own screen to show the error (inline or as a toast)
 * before the fallback does. Query results reach components a tick later, so this leaves room.
 */
export const UNSEEN_ERROR_DELAY_MS = 250;

/** An expired session anywhere sends the user back to sign in. */
function handleUnauthorized(error: unknown): boolean {
  if (isUnauthenticated(error) && !PUBLIC_PATHS.includes(window.location.pathname)) {
    window.location.assign('/sign-in');
    return true;
  }
  return false;
}

/**
 * A failed change must never pass silently. Most screens report their own failures; when one
 * doesn't (no onError, nothing rendered the message), this shows the usual error toast.
 */
function reportUnseenMutationError(error: unknown, mutation: Mutation<unknown, unknown, unknown, unknown>): void {
  if (handleUnauthorized(error) || mutation.options.onError) return;
  setTimeout(() => {
    if (!wasPresented(error)) notify.error(error);
  }, UNSEEN_ERROR_DELAY_MS);
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache({ onError: (error) => void handleUnauthorized(error) }),
    mutationCache: new MutationCache({ onError: (error, _variables, _context, mutation) => reportUnseenMutationError(error, mutation) }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: true,
        // Client errors (forbidden, not found, validation) won't succeed on retry.
        retry: (failureCount, error) => !isClientError(error) && failureCount < 2,
      },
    },
  });
}
