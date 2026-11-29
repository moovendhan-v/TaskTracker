import { beforeAll, describe, expect, it } from 'vitest';
import { TestUser } from './support/api-client.js';
import { addMember, createWorkspace, type WorkspaceFixture } from './support/fixtures.js';

const COUNTS = `query($w: ID!) { spaceSidebarCounts(workspaceId: $w) {
  spaceId openTasks overdueTasks dueSoonTasks myOpenTasks openBugs urgentBugs
  activeSprintName activeSprintEndDate activeSprintDone activeSprintTotal enabledAutomations openQaPlans docs } }`;
const CREATE_TASK = 'mutation($w: ID!, $l: ID!, $input: CreateTaskInput!) { createTask(workspaceId: $w, listId: $l, input: $input) { id } }';
const REPORT_BUG = 'mutation($w: ID!, $input: ReportBugInput!) { reportBug(workspaceId: $w, input: $input) { __typename } }';
const CREATE_SPRINT = 'mutation($w: ID!, $s: ID!, $input: CreateSprintInput!) { createSprint(workspaceId: $w, spaceId: $s, input: $input) { id } }';
const START_SPRINT = 'mutation($w: ID!, $s: ID!) { startSprint(workspaceId: $w, sprintId: $s) { id } }';
const CREATE_AUTOMATION = 'mutation($w: ID!, $s: ID!, $input: SaveAutomationInput!) { createAutomation(workspaceId: $w, spaceId: $s, input: $input) { id } }';
const CREATE_DOC = 'mutation($w: ID!, $input: CreateDocumentInput!) { createDocument(workspaceId: $w, input: $input) { id } }';

type Counts = Record<string, number | string | null>;

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString();

/** The sidebar's per-project counts: one query, everything a project shows. */
describe('space sidebar counts', () => {
  let ws: WorkspaceFixture;
  let member: TestUser;
  const counts = async (user: TestUser): Promise<Counts> =>
    (await user.data<{ spaceSidebarCounts: Counts[] }>(COUNTS, { w: ws.workspaceId })).spaceSidebarCounts.find((row) => row.spaceId === ws.spaceId)!;

  beforeAll(async () => {
    ws = await createWorkspace('Sidebar owner', 'Sidebar');
    member = await TestUser.signUp('Sidebar member');
    await addMember(ws, member, 'Member');
  });

  it('starts at zero for a new project', async () => {
    expect(await counts(ws.owner)).toMatchObject({ openTasks: 0, overdueTasks: 0, openBugs: 0, activeSprintName: null, enabledAutomations: 0, docs: 0 });
  });

  it('counts tasks, bugs, the running sprint, automations and docs', async () => {
    const w = ws.workspaceId;
    await ws.owner.data(CREATE_TASK, { w, l: ws.listId, input: { title: 'Late', dueDate: day(-2), assigneeId: member.id } });
    await ws.owner.data(CREATE_TASK, { w, l: ws.listId, input: { title: 'Soon', dueDate: day(2) } });
    await ws.owner.data(CREATE_TASK, { w, l: ws.listId, input: { title: 'Someday' } });
    await ws.owner.data(REPORT_BUG, { w, input: { spaceId: ws.spaceId, listId: ws.listId, title: 'Crash on save', severity: 'P0' } });
    await ws.owner.data(REPORT_BUG, { w, input: { spaceId: ws.spaceId, listId: ws.listId, title: 'Typo', severity: 'P3' } });
    const sprint = (await ws.owner.data<{ createSprint: { id: string } }>(CREATE_SPRINT, { w, s: ws.spaceId, input: { name: 'Sprint 1', startDate: day(-1).slice(0, 10), endDate: day(10).slice(0, 10) } })).createSprint.id;
    await ws.owner.data(START_SPRINT, { w, s: sprint });
    await ws.owner.data(CREATE_AUTOMATION, { w, s: ws.spaceId, input: { name: 'Triage', trigger: { type: 'task_created' }, actions: [{ type: 'set_priority', priority: 'high' }] } });
    await ws.owner.data(CREATE_DOC, { w, input: { title: 'Plan', spaceId: ws.spaceId } });

    const mine = await counts(member);
    expect(mine).toMatchObject({
      openTasks: 5, // three tasks and two bugs
      overdueTasks: 1,
      dueSoonTasks: 1,
      myOpenTasks: 1,
      openBugs: 2,
      urgentBugs: 1,
      activeSprintName: 'Sprint 1',
      activeSprintEndDate: day(10).slice(0, 10),
      enabledAutomations: 1,
      docs: 1,
    });
    // "Yours" is per person.
    expect((await counts(ws.owner)).myOpenTasks).toBe(0);
  });

  it('is only for members of the workspace', async () => {
    const stranger = await TestUser.signUp('Sidebar stranger');
    expect((await stranger.error(COUNTS, { w: ws.workspaceId })).code).toBe('NOT_FOUND');
  });
});
