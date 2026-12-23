import { MutationCache, QueryCache, QueryClient, type Mutation, type Query } from '@tanstack/react-query';
import { notify } from '@/components/kit/notify';
import { confirmSignedIn } from '@/core/auth/session';
import { isClientError, isUnauthenticated, wasPresented } from '@/lib/errors';

const PUBLIC_PATHS = ['/sign-in', '/sign-up', '/forgot-password', '/reset-password'];

/**
 * How long a failed change waits for its own screen to show the error (inline or as a toast)
 * before the fallback does. Query results reach components a tick later, so this leaves room.
 */
export const UNSEEN_ERROR_DELAY_MS = 250;

/** A query that is refetched after a "signed out" answer and fails the same way again redirects. */
const RECHECK_WINDOW_MS = 10_000;
type AnyQuery = Query<unknown, unknown, unknown, readonly unknown[]>;
const rechecked = new WeakMap<AnyQuery, number>();

function signIn(): void {
  if (!PUBLIC_PATHS.includes(window.location.pathname)) window.location.assign('/sign-in');
}

/**
 * An expired session anywhere sends the user back to sign in. One "signed out" answer isn't proof:
 * turning two-step sign-in on or off swaps the session, and a request that left with the old cookie
 * a moment before is turned away. So the auth server is asked first; if this browser is still
 * signed in, `stillSignedIn` runs instead (the query is fetched again, the change reports its error).
 */
function handleUnauthorized(error: unknown, stillSignedIn: () => void): boolean {
  if (!isUnauthenticated(error) || PUBLIC_PATHS.includes(window.location.pathname)) return false;
  void confirmSignedIn().then((signedIn) => (signedIn ? stillSignedIn() : signIn()));
  return true;
}

function refetchOnce(client: QueryClient, query: AnyQuery): void {
  const last = rechecked.get(query);
  if (last !== undefined && Date.now() - last < RECHECK_WINDOW_MS) return signIn();
  rechecked.set(query, Date.now());
  void client.invalidateQueries({ queryKey: query.queryKey, exact: true });
}

/**
 * A failed change must never pass silently. Most screens report their own failures; when one
 * doesn't (no onError, nothing rendered the message), this shows the usual error toast.
 */
function reportUnseenMutationError(error: unknown, mutation: Mutation<unknown, unknown, unknown, unknown>): void {
  if (handleUnauthorized(error, () => reportUnseen(error, mutation))) return;
  reportUnseen(error, mutation);
}

function reportUnseen(error: unknown, mutation: Mutation<unknown, unknown, unknown, unknown>): void {
  if (mutation.options.onError) return;
  setTimeout(() => {
    if (!wasPresented(error)) notify.error(error);
  }, UNSEEN_ERROR_DELAY_MS);
}

export function createQueryClient(): QueryClient {
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: (error, query) => void handleUnauthorized(error, () => refetchOnce(client, query)) }),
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
  return client;
}
