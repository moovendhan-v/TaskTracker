import { parse, type OperationDefinitionNode } from 'graphql';
import { describe, expect, it } from 'vitest';
import { metricsAuthorized as authorized } from './registry.js';
import { rootField } from './runtime-metrics.js';

const operation = (source: string) => parse(source).definitions[0] as OperationDefinitionNode;

describe('rootField', () => {
  it('labels an operation by its single root field, never by alias, arguments or variables', () => {
    expect(rootField(operation('query Mine($w: ID!) { mine: searchTasks(workspaceId: $w) { total } }'))).toBe('searchTasks');
    expect(rootField(operation('mutation { createTask(input: {title: "secret title"}) { id } }'))).toBe('createTask');
  });

  it('uses fixed labels for several fields, fragments and unparsed requests', () => {
    expect(rootField(operation('{ a: task(id: 1) { id } b: task(id: 2) { id } }'))).toBe('multiple');
    expect(rootField(operation('{ ... on Query { me { id } } }'))).toBe('other');
    expect(rootField(undefined)).toBe('unknown');
  });
});

describe('authorized', () => {
  const token = 't'.repeat(40);

  it('allows anything when no token is configured (loopback listener)', () => {
    expect(authorized({ headers: {} }, undefined)).toBe(true);
  });

  it('needs the exact bearer token otherwise', () => {
    expect(authorized({ headers: { authorization: `Bearer ${token}` } }, token)).toBe(true);
    expect(authorized({ headers: { authorization: `Bearer ${token}x` } }, token)).toBe(false);
    expect(authorized({ headers: { authorization: token } }, token)).toBe(false);
    expect(authorized({ headers: {} }, token)).toBe(false);
  });
});
