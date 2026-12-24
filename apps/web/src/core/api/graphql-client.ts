import { createGraphQLClient } from '@taskflow/sdk';

/**
 * The only TaskFlow API client in the app. Every call is a typed GraphQL
 * operation from @taskflow/sdk, sent to the same origin (`/api/graphql`): the
 * Vite dev proxy or nginx forwards it to the API.
 */
/** Queries issued together (a screen's components mounting) go as one request: see the SDK's graphql-batch. */
export const graphql = createGraphQLClient({ batch: true });
