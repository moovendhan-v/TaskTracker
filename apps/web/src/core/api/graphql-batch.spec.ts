import { describe, expect, it, vi } from 'vitest';
import { AiSettingsDocument, CreateCommentDocument, createBatcher, mergeOperations, parseOperation, SubtasksDocument, TaskDocument, TaskWatchersDocument } from '@taskflow/sdk';

const w = '11111111-1111-4111-8111-111111111111';
const t = '22222222-2222-4222-8222-222222222222';

describe('parseOperation', () => {
  it('reads a generated query: variables, root keys and fragments', () => {
    const parsed = parseOperation(SubtasksDocument.toString())!;
    expect(parsed.kind).toBe('query');
    expect(parsed.name).toBe('Subtasks');
    expect([...parsed.variables.keys()]).toEqual(['workspaceId', 'taskId']);
    expect(parsed.rootKeys).toEqual(['subtasks']);
    expect([...parsed.fragments.keys()]).toContain('TaskFields');
  });

  it('reads aliases as response keys, and recognises mutations', () => {
    expect(parseOperation('query A($w: ID!) { mine: tasks(w: $w) { id } other(x: "{") @include(if: true) }')!.rootKeys).toEqual(['mine', 'other']);
    expect(parseOperation(CreateCommentDocument.toString())!.kind).toBe('mutation');
  });
});

describe('mergeOperations', () => {
  it('unions root fields and variables, with each fragment once', () => {
    const merged = mergeOperations([TaskDocument, SubtasksDocument, AiSettingsDocument].map((doc) => parseOperation(doc.toString())!))!;
    expect(merged.operationName).toBe('Batch_Task_Subtasks_AiSettings');
    expect(merged.query).toMatch(/^query Batch_Task_Subtasks_AiSettings\(\$workspaceId: ID!, \$taskId: ID!\) \{/);
    expect(merged.query.match(/fragment TaskFields on Task/g)).toHaveLength(1);
  });

  it('refuses root keys asked twice, or the same variable with two types', () => {
    const task = parseOperation(TaskDocument.toString())!;
    expect(mergeOperations([task, task])).toBeNull();
    expect(mergeOperations([parseOperation('query A($x: ID!) { a(x: $x) }')!, parseOperation('query B($x: String) { b(x: $x) }')!])).toBeNull();
  });
});

describe('createBatcher', () => {
  const ok = (data: Record<string, unknown>) => ({ status: 200, data, errors: [] });

  it('sends queries issued together as one request and gives each its own part', async () => {
    const send = vi.fn(async () => ok({ task: { id: t }, subtasks: [], taskWatchers: ['u1'] }));
    const run = createBatcher(send, { windowMs: 1 });
    const [a, b, c] = await Promise.all([
      run(TaskDocument.toString(), { workspaceId: w, taskId: t }),
      run(SubtasksDocument.toString(), { workspaceId: w, taskId: t }),
      run(TaskWatchersDocument.toString(), { workspaceId: w, taskId: t }),
    ]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(a!.data).toEqual({ task: { id: t } });
    expect(b!.data).toEqual({ subtasks: [] });
    expect(c!.data).toEqual({ taskWatchers: ['u1'] });
  });

  it('gives a field error only to the query that asked for it', async () => {
    const send = vi.fn(async () => ({ status: 200, data: { task: { id: t }, taskWatchers: null }, errors: [{ message: 'No', path: ['taskWatchers'], extensions: { code: 'FORBIDDEN' } }] }));
    const run = createBatcher(send, { windowMs: 1 });
    const [a, b] = await Promise.all([run(TaskDocument.toString(), { workspaceId: w, taskId: t }), run(TaskWatchersDocument.toString(), { workspaceId: w, taskId: t })]);
    expect(a!.errors).toEqual([]);
    expect(b!.errors[0]?.extensions?.['code']).toBe('FORBIDDEN');
  });

  it('sends each query alone when the merged one is rejected or nulled as a whole', async () => {
    const send = vi.fn(async (body: { operationName?: string }) =>
      body.operationName?.startsWith('Batch_') ? { status: 400, data: null, errors: [{ message: 'Validation failed' }] } : ok({ alone: body.operationName }),
    );
    const run = createBatcher(send, { windowMs: 1 });
    const [a, b] = await Promise.all([run(TaskDocument.toString(), { workspaceId: w, taskId: t }), run(SubtasksDocument.toString(), { workspaceId: w, taskId: t })]);
    expect(send).toHaveBeenCalledTimes(3);
    expect(a!.data).toEqual({ alone: 'Task' });
    expect(b!.data).toEqual({ alone: 'Subtasks' });
  });

  it('gives every query the answer when signed out, without retrying', async () => {
    const send = vi.fn(async () => ({ status: 401, data: null, errors: [{ message: 'Sign in', extensions: { code: 'UNAUTHENTICATED' } }] }));
    const run = createBatcher(send, { windowMs: 1 });
    const results = await Promise.all([TaskDocument, SubtasksDocument, TaskWatchersDocument].map((doc) => run(doc.toString(), { workspaceId: w, taskId: t })!));
    expect(send).toHaveBeenCalledTimes(1);
    expect(results.every((result) => result!.errors[0]?.extensions?.['code'] === 'UNAUTHENTICATED')).toBe(true);
  });

  it('splits a merged query that is over the cost limit into halves, merged again', async () => {
    const send = vi.fn(async (body: { operationName?: string; query: string }) => {
      const roots = (body.operationName ?? '').replace(/^Batch_/, '').split('_');
      if (roots.length > 2) return { status: 400, data: null, errors: [{ message: 'Query is too complex (5597)', extensions: { code: 'QUERY_TOO_COMPLEX' } }] };
      return ok({ task: { id: t }, subtasks: [], taskWatchers: [], aiSettings: {} });
    });
    const run = createBatcher(send, { windowMs: 1 });
    const results = await Promise.all([TaskDocument, SubtasksDocument, TaskWatchersDocument, AiSettingsDocument].map((doc) => run(doc.toString(), { workspaceId: w, taskId: t })!));
    expect(send).toHaveBeenCalledTimes(3);
    expect(results.map((result) => Object.keys(result!.data!))).toEqual([['task'], ['subtasks'], ['taskWatchers'], ['aiSettings']]);
  });

  it('sends a query asked twice at once only once, and still merges the rest', async () => {
    const send = vi.fn(async () => ok({ task: { id: t }, taskWatchers: [] }));
    const run = createBatcher(send, { windowMs: 1 });
    const [a, b, c] = await Promise.all([
      run(TaskDocument.toString(), { workspaceId: w, taskId: t }),
      run(TaskDocument.toString(), { workspaceId: w, taskId: t }),
      run(TaskWatchersDocument.toString(), { workspaceId: w, taskId: t }),
    ]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(a!.data).toEqual({ task: { id: t } });
    expect(b!.data).toEqual({ task: { id: t } });
    expect(c!.data).toEqual({ taskWatchers: [] });
  });

  it('puts the same field with different variables in separate requests', async () => {
    const send = vi.fn(async (body: { variables: Record<string, unknown> }) => ok({ task: { id: body.variables['taskId'] } }));
    const run = createBatcher(send, { windowMs: 1 });
    const [a, b] = await Promise.all([run(TaskDocument.toString(), { workspaceId: w, taskId: t }), run(TaskDocument.toString(), { workspaceId: w, taskId: w })]);
    expect(send).toHaveBeenCalledTimes(2);
    expect([a!.data, b!.data]).toEqual([{ task: { id: t } }, { task: { id: w } }]);
  });

  it('keeps queries whose variables disagree apart, and leaves mutations alone', async () => {
    const send = vi.fn(async () => ok({ task: null }));
    const run = createBatcher(send, { windowMs: 1 });
    await Promise.all([run(TaskDocument.toString(), { workspaceId: w, taskId: t }), run(TaskDocument.toString(), { workspaceId: w, taskId: w })]);
    expect(send).toHaveBeenCalledTimes(2);
    expect(run(CreateCommentDocument.toString(), { workspaceId: w, taskId: t, input: { body: 'x' } })).toBeNull();
  });
});
