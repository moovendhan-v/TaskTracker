import type { ApolloServerPlugin } from '@apollo/server';
import { GraphQLError, Kind, type DocumentNode, type OperationDefinitionNode } from 'graphql';
import { fieldExtensionsEstimator, getComplexity, simpleEstimator } from 'graphql-query-complexity';

/** Most root fields in one operation (the web client merges a screen's queries into one request). */
export const MAX_ROOT_FIELDS = 16;

const tooComplex = (message: string) => new GraphQLError(message, { extensions: { code: 'QUERY_TOO_COMPLEX', http: { status: 400 } } });

/**
 * Rejects operations that cost too much before any resolver runs. Each root field may cost up to
 * `maxComplexity` (what one query could always cost), and an operation may have at most
 * MAX_ROOT_FIELDS of them, so merging a screen's queries into one request costs what sending them
 * separately did, and no more. Rate limits still count each root field: the throttler guard runs
 * once per root resolver. Fields can raise their own cost with `@Field({ complexity })`.
 */
export function complexityPlugin(maxComplexity: number): ApolloServerPlugin {
  return {
    async requestDidStart() {
      return {
        async didResolveOperation({ request, document, schema, operation }) {
          if (!operation) return;
          const selections = operation.selectionSet.selections;
          if (selections.length > MAX_ROOT_FIELDS) throw tooComplex(`Query has ${selections.length} root fields; the limit is ${MAX_ROOT_FIELDS}`);
          for (const selection of selections) {
            // The operation with just this root field (fragments kept, so spreads still resolve).
            const single: OperationDefinitionNode = { ...operation, selectionSet: { ...operation.selectionSet, selections: [selection] } };
            const query: DocumentNode = {
              ...document,
              definitions: document.definitions.map((definition) => (definition === operation ? single : definition)).filter(
                (definition) => definition.kind !== Kind.OPERATION_DEFINITION || definition === single,
              ),
            };
            const complexity = getComplexity({
              schema,
              query,
              variables: request.variables,
              estimators: [fieldExtensionsEstimator(), simpleEstimator({ defaultComplexity: 1 })],
            });
            if (complexity > maxComplexity) throw tooComplex(`Query is too complex (${complexity}); the limit is ${maxComplexity}`);
          }
        },
      };
    },
  };
}
