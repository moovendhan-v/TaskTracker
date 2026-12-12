import type { QueryClient } from '@tanstack/react-query';
import { CompleteSetupDocument, SetupStatusDocument } from '@taskflow/sdk';
import { graphql } from '@/core/api/graphql-client';

export interface CompleteSetupValues {
  /** One-time claim token printed to the server log on a fresh instance. */
  token: string;
  email: string;
  name: string;
  password: string;
}

export const setupApi = {
  /** True on a fresh appliance that has no platform admin yet. */
  status: async (): Promise<boolean> => (await graphql(SetupStatusDocument, {})).setupStatus.needed,
  /** Creates the first platform admin. Returns true once the instance is set up. */
  complete: async (input: CompleteSetupValues): Promise<boolean> => (await graphql(CompleteSetupDocument, { input })).completeSetup,
};

/** Cached across a navigation so route guards don't re-ask on every hop. The API still decides. */
const SETUP_KEY = ['setup', 'needed'] as const;

/**
 * Used by route guards. On a fresh instance (no admin) it returns true so the app can send the
 * visitor to `/setup`. If the check itself fails we return false — a transient error must not trap
 * an already-configured instance in the wizard; the real gate is the token-checked mutation.
 */
export async function setupNeeded(queryClient: QueryClient): Promise<boolean> {
  try {
    return await queryClient.ensureQueryData({ queryKey: SETUP_KEY, queryFn: setupApi.status, staleTime: Infinity });
  } catch {
    return false;
  }
}

/** Called once the wizard finishes, so guards stop routing to `/setup`. */
export function markSetupDone(queryClient: QueryClient): void {
  queryClient.setQueryData(SETUP_KEY, false);
}
