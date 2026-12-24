/**
 * Merges GraphQL queries issued at the same moment into one request.
 *
 * Opening a screen mounts several components, each asking for its own data (a task's panel asked
 * for 17 things, one request each). Queries issued within a few milliseconds whose variables agree
 * are sent as one operation: the union of their root fields, with each fragment once. Every caller
 * gets back only its own fields, so callers (and their caches) don't change.
 *
 * - Only queries are merged; mutations and subscriptions are sent as they are.
 * - A field that fails rejects only the caller that asked for it. If the server rejects or nulls the
 *   whole merged operation (a cost or size limit, validation, a failing non-null field), it is split
 *   in two and each half sent, merged again, down to single queries: a merge never turns one error
 *   into many.
 * - The documents are the SDK's generated ones: `query Name($v: T) { ... }` followed by fragments.
 */
import type { GraphQLFormattedError } from './graphql-error.js';

export interface ParsedOperation {
  kind: 'query' | 'mutation' | 'subscription';
  name: string;
  /** `$workspaceId: ID!` and so on, by variable name. */
  variables: Map<string, string>;
  /** The selection set's inside, without the outer braces. */
  body: string;
  /** Response keys of the root fields (aliases where given). */
  rootKeys: string[];
  /** Fragment definitions by name, full text. */
  fragments: Map<string, string>;
}

/** Splits a document into its top-level definitions (each `header { ... }`). */
function definitions(source: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = -1;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (char === '#') {
      // A comment runs to the end of the line.
      while (i < source.length && source[i] !== '\n') i++;
      continue;
    }
    if (char === '"') {
      // Skip strings (and block strings) so braces inside them don't count.
      const block = source.startsWith('"""', i);
      const end = block ? source.indexOf('"""', i + 3) : nextQuote(source, i + 1);
      i = end < 0 ? source.length : end + (block ? 2 : 0);
      continue;
    }
    if (depth === 0 && start < 0 && /\S/.test(char ?? '')) start = i;
    if (char === '{') depth++;
    if (char === '}') {
      depth--;
      if (depth === 0 && start >= 0) {
        parts.push(source.slice(start, i + 1).trim());
        start = -1;
      }
    }
  }
  return parts;
}

function nextQuote(source: string, from: number): number {
  for (let i = from; i < source.length; i++) {
    if (source[i] === '\\') i++;
    else if (source[i] === '"') return i;
  }
  return -1;
}

/** Response keys of the selections at the top of a selection set's inside. */
function topLevelKeys(body: string): string[] {
  const tokens = body.match(/\.\.\.|[A-Za-z_][A-Za-z0-9_]*|"(?:\\.|[^"\\])*"|[{}()@:$!=[\],]|-?\d[\d.eE+-]*/g) ?? [];
  const keys: string[] = [];
  let i = 0;
  // Skips a balanced (...) or {...} starting at tokens[i].
  const skipGroup = (open: string, close: string) => {
    if (tokens[i] !== open) return;
    let depth = 0;
    do {
      if (tokens[i] === open) depth++;
      else if (tokens[i] === close) depth--;
      i++;
    } while (i < tokens.length && depth > 0);
  };
  while (i < tokens.length) {
    const token = tokens[i]!;
    if (token === '...') throw new Error('Root-level fragment spreads are not merged');
    if (!/^[A-Za-z_]/.test(token)) throw new Error(`Unexpected ${token} in a selection set`);
    if (tokens[i + 1] === ':') {
      keys.push(token); // alias: the response key
      i += 3; // alias, ':', field name
    } else {
      keys.push(token);
      i += 1;
    }
    skipGroup('(', ')');
    while (tokens[i] === '@') {
      i += 2; // '@' and the directive's name
      skipGroup('(', ')');
    }
    skipGroup('{', '}');
  }
  return keys;
}

export function parseOperation(source: string): ParsedOperation | null {
  let operation: Omit<ParsedOperation, 'fragments'> | null = null;
  const fragments = new Map<string, string>();
  for (const definition of definitions(source)) {
    const header = definition.slice(0, definition.indexOf('{')).trim();
    const fragment = /^fragment\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(header);
    if (fragment) {
      fragments.set(fragment[1]!, definition);
      continue;
    }
    const match = /^(query|mutation|subscription)\s*([A-Za-z_][A-Za-z0-9_]*)?\s*(\(([\s\S]*)\))?\s*$/.exec(header);
    if (!match || operation) return null; // anonymous shorthand, directives on the operation, or two operations
    const variables = new Map<string, string>();
    for (const part of (match[4] ?? '').split(/,(?![^[]*\])/)) {
      const variable = /^\s*\$([A-Za-z_][A-Za-z0-9_]*)\s*:\s*([\s\S]+?)\s*$/.exec(part);
      if (variable) variables.set(variable[1]!, variable[2]!);
    }
    const body = definition.slice(definition.indexOf('{') + 1, definition.lastIndexOf('}'));
    try {
      operation = { kind: match[1] as ParsedOperation['kind'], name: match[2] ?? 'Anonymous', variables, body, rootKeys: topLevelKeys(body) };
    } catch {
      return null;
    }
  }
  return operation ? { ...operation, fragments } : null;
}

export interface MergedOperation {
  query: string;
  operationName: string;
}

/**
 * One query from several, or null when they can't share one: a variable typed differently, a root
 * key asked for twice, or a fragment name with two different bodies.
 */
export function mergeOperations(operations: readonly ParsedOperation[]): MergedOperation | null {
  const variables = new Map<string, string>();
  const keys = new Set<string>();
  const fragments = new Map<string, string>();
  for (const operation of operations) {
    if (operation.kind !== 'query') return null;
    for (const [name, type] of operation.variables) {
      if (variables.has(name) && variables.get(name) !== type) return null;
      variables.set(name, type);
    }
    for (const key of operation.rootKeys) {
      if (keys.has(key)) return null;
      keys.add(key);
    }
    for (const [name, text] of operation.fragments) {
      if (fragments.has(name) && fragments.get(name)!.replace(/\s+/g, ' ') !== text.replace(/\s+/g, ' ')) return null;
      fragments.set(name, text);
    }
  }
  const operationName = `Batch_${operations.map((operation) => operation.name).join('_')}`;
  const variableList = [...variables].map(([name, type]) => `$${name}: ${type}`).join(', ');
  const query = [
    `query ${operationName}${variableList ? `(${variableList})` : ''} {`,
    ...operations.map((operation) => operation.body.trim()),
    '}',
    ...fragments.values(),
  ].join('\n');
  return { query, operationName };
}

export interface RawResponse {
  status: number;
  data: Record<string, unknown> | null;
  errors: GraphQLFormattedError[];
}

export type Send = (body: { query: string; variables: Record<string, unknown>; operationName?: string }) => Promise<RawResponse>;

interface Pending {
  parsed: ParsedOperation;
  query: string;
  variables: Record<string, unknown>;
  resolve: (response: RawResponse) => void;
}

export interface BatcherOptions {
  /** How long queries are collected before they are sent, in ms. */
  windowMs?: number;
  /** Most queries in one request. */
  maxOperations?: number;
}

/**
 * Whether two queries can share one operation: no root key in both, and no variable with two
 * different values or types.
 */
function compatible(a: Pending, b: Pending): boolean {
  if (a.parsed.rootKeys.some((key) => b.parsed.rootKeys.includes(key))) return false;
  for (const key of Object.keys(b.variables)) {
    if (key in a.variables && JSON.stringify(a.variables[key]) !== JSON.stringify(b.variables[key])) return false;
  }
  for (const [name, type] of b.parsed.variables) {
    const other = a.parsed.variables.get(name);
    if (other !== undefined && other !== type) return false;
  }
  return true;
}

/**
 * Queues queries and sends them merged. `run(query, variables)` resolves with the caller's own part
 * of the response: its root keys in `data`, and only the errors about them.
 */
export function createBatcher(send: Send, options: BatcherOptions = {}) {
  const windowMs = options.windowMs ?? 4;
  const maxOperations = options.maxOperations ?? 12;
  let queue: Pending[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;

  const alone = async (pending: Pending) => pending.resolve(await send({ query: pending.query, variables: pending.variables, operationName: pending.parsed.name }));

  const flushGroup = async (group: Pending[]): Promise<unknown> => {
    if (group.length === 1) return alone(group[0]!);
    const merged = mergeOperations(group.map((pending) => pending.parsed));
    if (!merged) return Promise.all(group.map(alone));
    const variables = Object.assign({}, ...group.map((pending) => pending.variables)) as Record<string, unknown>;
    let response: RawResponse;
    try {
      response = await send({ query: merged.query, variables, operationName: merged.operationName });
    } catch {
      return Promise.all(group.map(alone));
    }
    // Rejected or nulled as a whole (a cost or size limit, validation, a failing non-null field):
    // halves, merged again, down to single queries, so one bad query only costs its own answer.
    // Signed out, every query would fail the same way: they all get that answer.
    const unplaced = response.errors.some((error) => !error.path?.length);
    if (!response.data || unplaced) {
      if (response.errors.some((error) => error.extensions?.['code'] === 'UNAUTHENTICATED')) {
        for (const pending of group) pending.resolve({ status: response.status, data: null, errors: response.errors });
        return;
      }
      const middle = Math.ceil(group.length / 2);
      return Promise.all([flushGroup(group.slice(0, middle)), flushGroup(group.slice(middle))]);
    }
    for (const pending of group) {
      const own = new Set(pending.parsed.rootKeys);
      const data: Record<string, unknown> = {};
      for (const key of own) data[key] = response.data[key];
      pending.resolve({ status: response.status, data, errors: response.errors.filter((error) => own.has(String(error.path?.[0]))) });
    }
  };

  const flush = () => {
    timer = undefined;
    const pending = queue;
    queue = [];
    // The same query with the same variables, asked twice at once (two components): sent once.
    const unique = new Map<string, Pending>();
    for (const item of pending) {
      const key = `${item.query}\u0000${JSON.stringify(item.variables)}`;
      const first = unique.get(key);
      if (!first) {
        unique.set(key, item);
        continue;
      }
      const resolveFirst = first.resolve;
      first.resolve = (response) => {
        resolveFirst(response);
        item.resolve(response);
      };
    }
    const groups: Pending[][] = [];
    for (const item of unique.values()) {
      const group = groups.find((candidate) => candidate.length < maxOperations && candidate.every((other) => compatible(other, item)));
      if (group) group.push(item);
      else groups.push([item]);
    }
    for (const group of groups) void flushGroup(group);
  };

  return function run(query: string, variables: Record<string, unknown>): Promise<RawResponse> | null {
    const parsed = parseOperation(query);
    if (!parsed || parsed.kind !== 'query') return null;
    return new Promise<RawResponse>((resolve) => {
      queue.push({ parsed, query, variables, resolve });
      timer ??= setTimeout(flush, windowMs);
    });
  };
}
