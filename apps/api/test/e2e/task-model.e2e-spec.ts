import { beforeAll, describe, expect, it } from 'vitest';
import { TestUser } from './support/api-client.js';
import { addMember, createWorkspace, type WorkspaceFixture } from './support/fixtures.js';

const TASK = 'id number title type parentId statusId status { name category } completedAt subtaskCount startDate dueDate estimateMinutes progress customFields';

interface Task {
  id: string;
  number: number;
  title: string;
  status: { name: string; category: string };
  completedAt: string | null;
  subtaskCount: number;
  customFields: Record<string, unknown>;
}

describe('task model: statuses, numbers, subtasks, relations, custom fields, activity', () => {
  let ws: WorkspaceFixture;
  let member: TestUser;
  const vars = (extra: Record<string, unknown> = {}) => ({ w: ws.workspaceId, ...extra });
  const create = (input: Record<string, unknown>, user?: TestUser) =>
    (user ?? ws.owner)
      .data<{ createTask: Task }>(`mutation($w: ID!, $l: ID!, $input: CreateTaskInput!) { createTask(workspaceId: $w, listId: $l, input: $input) { ${TASK} } }`, vars({ l: ws.listId, input }))
      .then((r) => r.createTask);
  const update = (taskId: string, input: Record<string, unknown>, user?: TestUser) =>
    (user ?? ws.owner)
      .data<{ updateTask: Task }>(`mutation($w: ID!, $t: ID!, $input: UpdateTaskInput!) { updateTask(workspaceId: $w, taskId: $t, input: $input) { ${TASK} } }`, vars({ t: taskId, input }))
      .then((r) => r.updateTask);

  beforeAll(async () => {
    ws = await createWorkspace('Model owner');
    member = await TestUser.signUp('Model member');
    await addMember(ws, member, 'Member');
  });

  it('numbers tasks created at the same time uniquely and in sequence', async () => {
    // Numbers come from a counter committed apart from each create, so creates don't queue on it.
    const before = await create({ title: 'Before the burst' });
    const burst = await Promise.all(Array.from({ length: 20 }, (_, i) => create({ title: `Burst ${i}` }, i % 2 ? member : undefined)));
    const numbers = burst.map((task) => task.number).sort((a, b) => a - b);
    expect(new Set(numbers).size).toBe(20);
    expect(numbers).toEqual(Array.from({ length: 20 }, (_, i) => before.number + 1 + i));
  });

  it('keeps the space and status of an edited task in its answer', async () => {
    // An edit writes only the changed fields; the answer still carries what the database holds.
    const task = await create({ title: 'Edit me', priority: 'low' });
    const changed = await ws.owner.data<{ updateTask: { id: string; title: string; priority: string; spaceId: string; status: { name: string } } }>(
      'mutation($w: ID!, $t: ID!, $input: UpdateTaskInput!) { updateTask(workspaceId: $w, taskId: $t, input: $input) { id title priority spaceId status { name } } }',
      vars({ t: task.id, input: { priority: 'urgent' } }),
    );
    expect(changed.updateTask).toMatchObject({ id: task.id, title: 'Edit me', priority: 'urgent', spaceId: ws.spaceId, status: { name: task.status.name } });
    const unchanged = await ws.owner.data<{ updateTask: { priority: string } }>(
      'mutation($w: ID!, $t: ID!, $input: UpdateTaskInput!) { updateTask(workspaceId: $w, taskId: $t, input: $input) { priority } }',
      vars({ t: task.id, input: { priority: 'urgent' } }),
    );
    expect(unchanged.updateTask.priority).toBe('urgent');
  });

  it('changes several tasks in one request, reporting the ones that cannot change', async () => {
    const BULK = 'mutation($w: ID!, $ids: [ID!]!, $input: BulkUpdateTasksInput!) { updateTasks(workspaceId: $w, taskIds: $ids, input: $input) { updatedIds failed { taskId message } } }';
    const PRIORITY = 'query($w: ID!, $t: ID!) { task(workspaceId: $w, taskId: $t) { priority status { category } } }';
    const a = await create({ title: 'Bulk A' });
    const b = await create({ title: 'Bulk B' });
    const blocker = await create({ title: 'Bulk blocker' });
    const blocked = await create({ title: 'Bulk blocked' });
    await ws.owner.data('mutation($w: ID!, $a: ID!, $b: ID!) { relateTasks(workspaceId: $w, taskId: $a, relatedTaskId: $b, kind: blocks) { id } }', vars({ a: blocker.id, b: blocked.id }));

    const { updateTasks: priorities } = await ws.owner.data<{ updateTasks: { updatedIds: string[]; failed: unknown[] } }>(BULK, vars({ ids: [a.id, b.id], input: { priority: 'urgent' } }));
    expect(priorities).toEqual({ updatedIds: [a.id, b.id], failed: [] });
    for (const id of [a.id, b.id]) expect((await ws.owner.data<{ task: { priority: string } }>(PRIORITY, vars({ t: id }))).task.priority).toBe('urgent');

    // Done needs the blocker finished: that task is reported, the other still changes.
    const statuses = (await ws.owner.data<{ statuses: { id: string; category: string }[] }>('query($w: ID!, $s: ID!) { statuses(workspaceId: $w, spaceId: $s) { id category } }', vars({ s: ws.spaceId }))).statuses;
    const done = statuses.find((status) => status.category === 'done')!;
    const { updateTasks: finishing } = await ws.owner.data<{ updateTasks: { updatedIds: string[]; failed: { taskId: string; message: string }[] } }>(BULK, vars({ ids: [blocked.id, a.id], input: { statusId: done.id } }));
    expect(finishing.updatedIds).toEqual([a.id]);
    expect(finishing.failed).toEqual([{ taskId: blocked.id, message: expect.stringMatching(/Blocked by #/) }]);
    expect((await ws.owner.data<{ task: { status: { category: string } } }>(PRIORITY, vars({ t: blocked.id }))).task.status.category).not.toBe('done');

    // Another workspace's task is not found here, and nothing else is refused because of it.
    const other = await createWorkspace('Bulk stranger');
    const { createTask: foreign } = await other.owner.data<{ createTask: { id: string } }>('mutation($w: ID!, $l: ID!) { createTask(workspaceId: $w, listId: $l, input: { title: "Not yours" }) { id } }', { w: other.workspaceId, l: other.listId });
    const { updateTasks: mixed } = await ws.owner.data<{ updateTasks: { updatedIds: string[]; failed: { taskId: string }[] } }>(BULK, vars({ ids: [foreign.id, b.id], input: { priority: 'low' } }));
    expect(mixed.updatedIds).toEqual([b.id]);
    expect(mixed.failed.map((failure) => failure.taskId)).toEqual([foreign.id]);
    expect((await other.owner.data<{ task: { priority: string } }>(PRIORITY, { w: other.workspaceId, t: foreign.id })).task.priority).toBe('none');

    // Bulk edits of the same tasks at the same time, in opposite orders, both go through.
    const many = [a, b, blocker];
    for (let round = 0; round < 5; round++) {
      const [up, down] = await Promise.all([
        ws.owner.data<{ updateTasks: { updatedIds: string[] } }>(BULK, vars({ ids: many.map((t) => t.id), input: { priority: 'high' } })),
        member.data<{ updateTasks: { updatedIds: string[] } }>(BULK, vars({ ids: many.map((t) => t.id).reverse(), input: { priority: 'normal' } })),
      ]);
      expect(up.updateTasks.updatedIds).toHaveLength(3);
      expect(down.updateTasks.updatedIds).toHaveLength(3);
    }

    // Ids are checked before anything runs, and the change needs a field.
    expect((await ws.owner.error(BULK, vars({ ids: ['not-an-id'], input: { priority: 'low' } }))).message).toMatch(/valid ids/);
    expect((await ws.owner.error(BULK, vars({ ids: [a.id], input: {} }))).message).toMatch(/status, priority or assignee/);
  });

  it('limits how many bulk edits a user sends a minute, apart from single edits', async () => {
    const BULK = 'mutation($w: ID!, $ids: [ID!]!, $input: BulkUpdateTasksInput!) { updateTasks(workspaceId: $w, taskIds: $ids, input: $input) { updatedIds } }';
    const task = await create({ title: 'Bulk limit' });
    const sender = await TestUser.signUp('Bulk sender');
    await addMember(ws, sender, 'Member');
    // 20 a minute with the default RATE_LIMIT_PER_MINUTE (120).
    const results = [];
    for (let i = 0; i < 21; i++) results.push(await sender.gql(BULK, vars({ ids: [task.id], input: { priority: i % 2 ? 'low' : 'high' } })));
    expect(results.slice(0, 20).every((result) => !result.errors)).toBe(true);
    expect(results[20]?.errors?.[0]?.extensions?.code).toBe('TOO_MANY_REQUESTS');
    // A single edit counts against the normal limit, not this one.
    await sender.data('mutation($w: ID!, $t: ID!) { updateTask(workspaceId: $w, taskId: $t, input: { priority: urgent }) { id } }', vars({ t: task.id }));
  });

  it('finds tasks by text through the search index, current after renames, never in another workspace', async () => {
    const TEXT = 'query($w: ID!, $q: String!) { searchTasks(workspaceId: $w, query: { search: $q }) { total items { id title } } }';
    const found = async (q: string, user = ws.owner, w = ws.workspaceId) => (await user.data<{ searchTasks: { items: { id: string }[] } }>(TEXT, { w, q })).searchTasks.items.map((task) => task.id);
    const task = await create({ title: 'Quokka migration plan' });
    expect(await found('quokka')).toEqual([task.id]);
    expect(await found(`#${task.number}`)).toContain(task.id);
    await update(task.id, { title: 'Wombat migration plan' });
    expect(await found('quokka')).toEqual([]);
    expect(await found('wombat')).toEqual([task.id]);
    const other = await createWorkspace('Search stranger');
    await other.owner.data('mutation($w: ID!, $l: ID!) { createTask(workspaceId: $w, listId: $l, input: { title: "Wombat elsewhere" }) { id } }', { w: other.workspaceId, l: other.listId });
    expect(await found('wombat')).toEqual([task.id]);
    expect(await found('wombat', other.owner, other.workspaceId)).toHaveLength(1);
    expect(await found('wombat', other.owner, other.workspaceId)).not.toContain(task.id);
  });

  it('creates a task straight in a space, adding a "Tasks" list only when the space has none', async () => {
    const createInSpace = `mutation($w: ID!, $s: ID!, $input: CreateTaskInput!) { createTaskInSpace(workspaceId: $w, spaceId: $s, input: $input) { id listId status { name } } }`;
    const listsIn = async (spaceId: string) =>
      (await ws.owner.data<{ lists: { id: string; name: string; spaceId: string }[] }>('query($w: ID!) { lists(workspaceId: $w) { id name spaceId } }', vars())).lists.filter((list) => list.spaceId === spaceId);

    // A space with a list uses it.
    const { createTaskInSpace: inBacklog } = await ws.owner.data<{ createTaskInSpace: { listId: string } }>(createInSpace, vars({ s: ws.spaceId, input: { title: 'Into the backlog' } }));
    expect(inBacklog.listId).toBe(ws.listId);

    // A space without lists gets one, once.
    const { createSpace } = await ws.owner.data<{ createSpace: { id: string } }>('mutation($w: ID!) { createSpace(workspaceId: $w, input: { name: "Empty" }) { id } }', vars());
    const first = await ws.owner.data<{ createTaskInSpace: { listId: string; status: { name: string } } }>(createInSpace, vars({ s: createSpace.id, input: { title: 'First' } }));
    const second = await ws.owner.data<{ createTaskInSpace: { listId: string } }>(createInSpace, vars({ s: createSpace.id, input: { title: 'Second' } }));
    expect(second.createTaskInSpace.listId).toBe(first.createTaskInSpace.listId);
    expect(first.createTaskInSpace.status.name).toBe('To do');
    expect((await listsIn(createSpace.id)).map((list) => list.name)).toEqual(['Tasks']);

    // Another workspace's space is not found.
    const other = await createWorkspace('Other owner', 'Elsewhere');
    expect((await ws.owner.error(createInSpace, vars({ s: other.spaceId, input: { title: 'Nope' } }))).message).toMatch(/not found|access/i);
  });

  it('gives each space default statuses and lets managers customise them', async () => {
    expect(Object.keys(ws.statuses)).toEqual(['To do', 'In progress', 'In review', 'Blocked', 'Done']);
    const createStatus = 'mutation($w: ID!, $s: ID!, $input: CreateTaskStatusInput!) { createStatus(workspaceId: $w, spaceId: $s, input: $input) { id name category position } }';
    const { createStatus: qa } = await ws.owner.data<{ createStatus: { id: string; position: number } }>(createStatus, vars({ s: ws.spaceId, input: { name: 'QA', color: '#f59e0b', category: 'review' } }));
    expect(qa.position).toBe(6);
    expect((await member.error(createStatus, vars({ s: ws.spaceId, input: { name: 'Nope', color: '#000000', category: 'started' } }))).code).toBe('FORBIDDEN');
    expect((await ws.owner.error(createStatus, vars({ s: ws.spaceId, input: { name: 'qa', color: '#000000', category: 'started' } }))).code).toBe('CONFLICT');

    const ids = [qa.id, ...Object.values(ws.statuses)];
    const { reorderStatuses } = await ws.owner.data<{ reorderStatuses: { name: string }[] }>(
      'mutation($w: ID!, $s: ID!, $ids: [ID!]!) { reorderStatuses(workspaceId: $w, spaceId: $s, statusIds: $ids) { name } }',
      vars({ s: ws.spaceId, ids }),
    );
    expect(reorderStatuses.map((s) => s.name)).toEqual(['QA', 'To do', 'In progress', 'In review', 'Blocked', 'Done']);

    // Deleting a status moves its tasks first.
    const task = await create({ title: 'In QA', statusId: qa.id });
    await ws.owner.data('mutation($w: ID!, $s: ID!, $to: ID!) { deleteStatus(workspaceId: $w, statusId: $s, moveTasksTo: $to) }', vars({ s: qa.id, to: ws.statuses['In review'] }));
    const { task: moved } = await ws.owner.data<{ task: Task }>(`query($w: ID!, $t: ID!) { task(workspaceId: $w, taskId: $t) { ${TASK} } }`, vars({ t: task.id }));
    expect(moved.status.name).toBe('In review');
  });

  it('numbers tasks per workspace and finds them by number', async () => {
    const a = await create({ title: 'Numbered A' });
    const b = await create({ title: 'Numbered B', type: 'bug' });
    expect(b.number).toBe(a.number + 1);
    const { taskByNumber } = await member.data<{ taskByNumber: { title: string } }>('query($w: ID!, $n: Int!) { taskByNumber(workspaceId: $w, number: $n) { title } }', vars({ n: b.number }));
    expect(taskByNumber.title).toBe('Numbered B');
    const search = await ws.owner.data<{ searchTasks: { items: { title: string }[] } }>(
      'query($w: ID!, $q: ResourceQueryInput) { searchTasks(workspaceId: $w, query: $q) { items { title } } }',
      vars({ q: { search: `#${b.number}` } }),
    );
    expect(search.searchTasks.items.map((t) => t.title)).toContain('Numbered B');
  });

  it('keeps an optional work-in-progress limit per status, for its board column', async () => {
    const UPDATE = 'mutation($w: ID!, $s: ID!, $input: UpdateTaskStatusInput!) { updateStatus(workspaceId: $w, statusId: $s, input: $input) { name wipLimit } }';
    const LIST = 'query($w: ID!, $sp: ID!) { statuses(workspaceId: $w, spaceId: $sp) { name wipLimit } }';
    const inProgress = ws.statuses['In progress'];
    expect((await ws.owner.data<{ updateStatus: { wipLimit: number | null } }>(UPDATE, vars({ s: inProgress, input: { wipLimit: 3 } }))).updateStatus.wipLimit).toBe(3);
    // Renaming leaves the limit alone; null removes it.
    expect((await ws.owner.data<{ updateStatus: { wipLimit: number | null } }>(UPDATE, vars({ s: inProgress, input: { name: 'In progress' } }))).updateStatus.wipLimit).toBe(3);
    const listed = (await ws.owner.data<{ statuses: { name: string; wipLimit: number | null }[] }>(LIST, vars({ sp: ws.spaceId }))).statuses;
    expect(listed.find((status) => status.name === 'In progress')?.wipLimit).toBe(3);
    expect(listed.find((status) => status.name === 'To do')?.wipLimit).toBeNull();
    // 1 to 999, and only for people who manage the space.
    expect((await ws.owner.error(UPDATE, vars({ s: inProgress, input: { wipLimit: 0 } }))).code).toBe('BAD_USER_INPUT');
    expect((await ws.owner.error(UPDATE, vars({ s: inProgress, input: { wipLimit: 1000 } }))).code).toBe('BAD_USER_INPUT');
    expect((await member.error(UPDATE, vars({ s: inProgress, input: { wipLimit: 5 } }))).code).toBe('FORBIDDEN');
    expect((await ws.owner.data<{ updateStatus: { wipLimit: number | null } }>(UPDATE, vars({ s: inProgress, input: { wipLimit: null } }))).updateStatus.wipLimit).toBeNull();
  });

  it('records completion when a task enters a done status, and clears it on reopen', async () => {
    const task = await create({ title: 'Finish me' });
    expect((await update(task.id, { statusId: ws.statuses['Done'] })).completedAt).not.toBeNull();
    expect((await update(task.id, { statusId: ws.statuses['To do'] })).completedAt).toBeNull();
    const other = await createWorkspace('Other statuses');
    expect((await ws.owner.error(
      'mutation($w: ID!, $t: ID!, $s: ID!) { updateTask(workspaceId: $w, taskId: $t, input: { statusId: $s }) { id } }',
      vars({ t: task.id, s: other.statuses['Done'] }),
    )).code).toBe('NOT_FOUND');
  });

  it('nests subtasks and lists them', async () => {
    const parent = await create({ title: 'Epic' });
    await create({ title: 'Child 1', parentId: parent.id });
    await create({ title: 'Child 2', parentId: parent.id });
    const { subtasks } = await member.data<{ subtasks: { title: string }[] }>('query($w: ID!, $t: ID!) { subtasks(workspaceId: $w, taskId: $t) { title } }', vars({ t: parent.id }));
    expect(subtasks.map((t) => t.title)).toEqual(['Child 1', 'Child 2']);
    const { task } = await member.data<{ task: Task }>(`query($w: ID!, $t: ID!) { task(workspaceId: $w, taskId: $t) { ${TASK} } }`, vars({ t: parent.id }));
    expect(task.subtaskCount).toBe(2);
    const topLevel = await member.data<{ searchTasks: { items: { title: string }[] } }>(
      'query($w: ID!, $q: ResourceQueryInput) { searchTasks(workspaceId: $w, query: $q) { items { title } } }',
      vars({ q: { where: 'parentId[is_null]=&title[starts_with]=Child' } }),
    );
    expect(topLevel.searchTasks.items).toEqual([]);
  });

  it('relates tasks both ways and keeps an activity history', async () => {
    const a = await create({ title: 'Blocker' });
    const b = await create({ title: 'Blocked work' });
    await ws.owner.data('mutation($w: ID!, $a: ID!, $b: ID!) { relateTasks(workspaceId: $w, taskId: $a, relatedTaskId: $b, kind: blocks) { id } }', vars({ a: a.id, b: b.id }));
    const { taskRelations } = await member.data<{ taskRelations: { kind: string; outgoing: boolean; task: { title: string } }[] }>(
      'query($w: ID!, $t: ID!) { taskRelations(workspaceId: $w, taskId: $t) { kind outgoing task { title } } }',
      vars({ t: b.id }),
    );
    expect(taskRelations).toEqual([{ kind: 'blocks', outgoing: false, task: { title: 'Blocker' } }]);

    await update(a.id, { statusId: ws.statuses['In progress'], priority: 'urgent' });
    const { taskActivity } = await member.data<{ taskActivity: { kind: string; field: string | null; from: string | null; to: string | null }[] }>(
      'query($w: ID!, $t: ID!) { taskActivity(workspaceId: $w, taskId: $t) { kind field from to } }',
      vars({ t: a.id }),
    );
    expect(taskActivity).toEqual(
      expect.arrayContaining([
        { kind: 'changed', field: 'status', from: 'To do', to: 'In progress' },
        { kind: 'related', field: 'blocks', from: null, to: `#${b.number}` },
        { kind: 'created', field: null, from: null, to: null },
      ]),
    );
  });

  it('lets people watch tasks and notifies watchers about comments', async () => {
    const task = await create({ title: 'Watch me' });
    const { watchTask } = await member.data<{ watchTask: string[] }>('mutation($w: ID!, $t: ID!) { watchTask(workspaceId: $w, taskId: $t, watching: true) }', vars({ t: task.id }));
    expect(watchTask).toContain(member.id);
    await ws.owner.data('mutation($w: ID!, $t: ID!) { createComment(workspaceId: $w, taskId: $t, input: { body: "Heads up" }) { id } }', vars({ t: task.id }));
    const { notifications } = await member.data<{ notifications: { items: { kind: string; subject: string }[] } }>(
      'query($w: ID!) { notifications(workspaceId: $w) { items { kind subject } } }',
      vars(),
    );
    expect(notifications.items).toContainEqual({ kind: 'task_commented', subject: 'Watch me' });
  });

  it('validates custom field values by type and filters by them', async () => {
    const createField = 'mutation($w: ID!, $input: CreateCustomFieldInput!) { createCustomField(workspaceId: $w, input: $input) { id options { id label } } }';
    const { createCustomField: tier } = await ws.owner.data<{ createCustomField: { id: string; options: { id: string; label: string }[] } }>(createField, vars({
      input: { name: 'Tier', type: 'select', options: [{ label: 'Gold' }, { label: 'Silver' }] },
    }));
    const { createCustomField: points } = await ws.owner.data<{ createCustomField: { id: string } }>(createField, vars({ input: { name: 'Points', type: 'number' } }));
    const gold = tier.options.find((option) => option.label === 'Gold')!.id;

    const task = await create({ title: 'Custom', customFields: { [tier.id]: gold, [points.id]: 5 } });
    expect(task.customFields).toEqual({ [tier.id]: gold, [points.id]: 5 });
    expect((await ws.owner.error(
      'mutation($w: ID!, $l: ID!, $input: CreateTaskInput!) { createTask(workspaceId: $w, listId: $l, input: $input) { id } }',
      vars({ l: ws.listId, input: { title: 'Bad', customFields: { [points.id]: 'five' } } }),
    )).message).toBe('Points: use a number');

    const byTier = await ws.owner.data<{ searchTasks: { items: { title: string }[] } }>(
      'query($w: ID!, $q: ResourceQueryInput) { searchTasks(workspaceId: $w, query: $q) { items { title } } }',
      vars({ q: { where: `custom[${points.id}][gte]=5` } }),
    );
    expect(byTier.searchTasks.items.map((t) => t.title)).toEqual(['Custom']);

    const { resourceSchema } = await member.data<{ resourceSchema: { fields: { name: string; label: string }[] } }>(
      'query($w: ID!) { resourceSchema(workspaceId: $w, resource: "tasks") { fields { name label } } }',
      vars(),
    );
    expect(resourceSchema.fields).toContainEqual({ name: `custom.${tier.id}`, label: 'Tier' });

    await ws.owner.data('mutation($w: ID!, $f: ID!) { deleteCustomField(workspaceId: $w, fieldId: $f) }', vars({ f: points.id }));
    const { task: after } = await ws.owner.data<{ task: Task }>(`query($w: ID!, $t: ID!) { task(workspaceId: $w, taskId: $t) { ${TASK} } }`, vars({ t: task.id }));
    expect(after.customFields).toEqual({ [tier.id]: gold });
  });

  it('tracks project status and dates on spaces', async () => {
    const { updateSpace } = await ws.owner.data<{ updateSpace: { status: string; statusNote: string; startDate: string } }>(
      'mutation($w: ID!, $s: ID!) { updateSpace(workspaceId: $w, spaceId: $s, input: { status: at_risk, statusNote: "Vendor late", startDate: "2026-01-05", dueDate: "2026-03-31" }) { status statusNote startDate } }',
      vars({ s: ws.spaceId }),
    );
    expect(updateSpace).toEqual({ status: 'at_risk', statusNote: 'Vendor late', startDate: '2026-01-05' });
    expect((await ws.owner.error(
      'mutation($w: ID!, $s: ID!) { updateSpace(workspaceId: $w, spaceId: $s, input: { startDate: "2026-05-01", dueDate: "2026-04-01" }) { status } }',
      vars({ s: ws.spaceId }),
    )).code).toBe('BAD_USER_INPUT');
  });
});
