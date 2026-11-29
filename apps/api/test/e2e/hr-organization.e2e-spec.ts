import { beforeAll, describe, expect, it } from 'vitest';
import { TestUser } from './support/api-client.js';
import { runtimeDatabase, withScope } from './support/database.js';
import { addMember, createWorkspace, type WorkspaceFixture } from './support/fixtures.js';

const CREATE_WORKSPACE = 'mutation($input: CreateWorkspaceInput!) { createWorkspace(input: $input) { id } }';
const ROLES = 'query($w: ID!) { roles(workspaceId: $w) { id name } }';
const ADD_MEMBER = 'mutation($w: ID!, $input: AddMemberInput!) { addMember(workspaceId: $w, input: $input) { message } }';
const DEPARTMENTS = 'query($w: ID!) { departments(workspaceId: $w) { id name } }';
const CREATE_DEPARTMENT = 'mutation($w: ID!, $n: String!) { createDepartment(workspaceId: $w, input: { name: $n }) { id } }';
const LEAVE_TYPES = 'query($w: ID!) { leaveTypes(workspaceId: $w) { id name } }';
const CREATE_LEAVE_TYPE = 'mutation($w: ID!, $n: String!) { createLeaveType(workspaceId: $w, input: { name: $n, annualAllowanceDays: 20 }) { id } }';
const HOLIDAYS = 'query($w: ID!, $y: Int!) { holidays(workspaceId: $w, year: $y) { id day name } }';
const CREATE_HOLIDAY = 'mutation($w: ID!, $d: String!, $n: String!) { createHoliday(workspaceId: $w, input: { day: $d, name: $n }) { id day } }';
const DELETE_HOLIDAY = 'mutation($w: ID!, $h: ID!) { deleteHoliday(workspaceId: $w, holidayId: $h) { id } }';
const REQUEST_LEAVE = 'mutation($w: ID!, $input: RequestLeaveInput!) { requestLeave(workspaceId: $w, input: $input) { id days status } }';
const MY_LEAVE = 'query($w: ID!) { myLeaveRequests(workspaceId: $w) { id days } }';
const QUEUE = 'query($w: ID!) { leaveRequests(workspaceId: $w, status: pending) { total items { id } } }';
const DECIDE = 'mutation($w: ID!, $r: ID!) { decideLeaveRequest(workspaceId: $w, requestId: $r, input: { decision: approved }) { status } }';
const UPSERT_PROFILE = 'mutation($w: ID!, $u: ID!, $input: EmployeeProfileInput!) { upsertEmployeeProfile(workspaceId: $w, userId: $u, input: $input) { jobTitle } }';
const EMPLOYEES = 'query($w: ID!) { employees(workspaceId: $w) { userId jobTitle } }';

/** A5 phase 3: HR belongs to the organization, seen from each of its workspaces for that workspace's people. */
describe('HR per organization', () => {
  let ws: WorkspaceFixture;
  let second: string;
  let both: TestUser;
  let onlySecondAdmin: TestUser;
  let leaveTypeId: string;

  beforeAll(async () => {
    ws = await createWorkspace('HR org owner', 'HR first');
    second = (await ws.owner.data<{ createWorkspace: { id: string } }>(CREATE_WORKSPACE, { input: { name: 'HR second', organizationId: ws.organizationId } })).createWorkspace.id;
    const secondRoles = Object.fromEntries((await ws.owner.data<{ roles: { id: string; name: string }[] }>(ROLES, { w: second })).roles.map((role) => [role.name, role.id]));
    both = await TestUser.signUp('In both workspaces');
    onlySecondAdmin = await TestUser.signUp('Admin of the second only');
    await addMember(ws, both, 'Member');
    await ws.owner.data(ADD_MEMBER, { w: second, input: { email: both.email, roleId: secondRoles['Member'] } });
    await ws.owner.data(ADD_MEMBER, { w: second, input: { email: onlySecondAdmin.email, roleId: secondRoles['Admin'] } });
  });

  it('shares departments and leave types across the organization’s workspaces', async () => {
    await ws.owner.data(CREATE_DEPARTMENT, { w: ws.workspaceId, n: 'Shared engineering' });
    leaveTypeId = (await ws.owner.data<{ createLeaveType: { id: string } }>(CREATE_LEAVE_TYPE, { w: ws.workspaceId, n: 'Shared annual' })).createLeaveType.id;
    expect((await ws.owner.data<{ departments: { name: string }[] }>(DEPARTMENTS, { w: second })).departments.map((d) => d.name)).toContain('Shared engineering');
    expect((await both.data<{ leaveTypes: { id: string }[] }>(LEAVE_TYPES, { w: second })).leaveTypes.map((t) => t.id)).toContain(leaveTypeId);
  });

  it('lets only the organization’s owners and admins change what the whole organization shares', async () => {
    // An admin of one workspace has hr.manage there, but departments and leave types are everyone's.
    expect((await onlySecondAdmin.error(CREATE_DEPARTMENT, { w: second, n: 'Rogue' })).message).toMatch(/whole organization/);
    expect((await onlySecondAdmin.error(CREATE_LEAVE_TYPE, { w: second, n: 'Rogue' })).message).toMatch(/whole organization/);
    expect((await onlySecondAdmin.error(CREATE_HOLIDAY, { w: second, d: '2027-01-01', n: 'Rogue' })).message).toMatch(/whole organization/);
  });

  it('keeps a holiday calendar that leave doesn’t count', async () => {
    // Wednesday 2027-03-10 is a holiday; Monday to Friday that week is then 4 days.
    const holiday = (await ws.owner.data<{ createHoliday: { id: string; day: string } }>(CREATE_HOLIDAY, { w: ws.workspaceId, d: '2027-03-10', n: 'Founders day' })).createHoliday;
    expect(holiday.day).toBe('2027-03-10');
    expect((await ws.owner.error(CREATE_HOLIDAY, { w: ws.workspaceId, d: '2027-03-10', n: 'Twice' })).message).toMatch(/already a holiday/);
    expect((await both.data<{ holidays: { name: string }[] }>(HOLIDAYS, { w: second, y: 2027 })).holidays.map((h) => h.name)).toEqual(['Founders day']);

    const asked = (await both.data<{ requestLeave: { id: string; days: number } }>(REQUEST_LEAVE, { w: ws.workspaceId, input: { leaveTypeId, startDate: '2027-03-08', endDate: '2027-03-12' } })).requestLeave;
    expect(asked.days).toBe(4);
    // Theirs from either workspace.
    expect((await both.data<{ myLeaveRequests: { id: string }[] }>(MY_LEAVE, { w: second })).myLeaveRequests.map((r) => r.id)).toContain(asked.id);
    // A day off alone isn't time off.
    expect((await both.error(REQUEST_LEAVE, { w: ws.workspaceId, input: { leaveTypeId, startDate: '2027-03-10', endDate: '2027-03-10' } })).message).toMatch(/no working days/);

    const removable = (await ws.owner.data<{ createHoliday: { id: string } }>(CREATE_HOLIDAY, { w: ws.workspaceId, d: '2027-12-24', n: 'Eve' })).createHoliday.id;
    await ws.owner.data(DELETE_HOLIDAY, { w: ws.workspaceId, h: removable });
    expect((await both.data<{ holidays: { id: string }[] }>(HOLIDAYS, { w: second, y: 2027 })).holidays.map((h) => h.id)).not.toContain(removable);
  });

  it('lets a workspace’s approvers decide for its own people only', async () => {
    const outsider = await TestUser.signUp('First workspace only');
    await addMember(ws, outsider, 'Member');
    const theirs = (await outsider.data<{ requestLeave: { id: string } }>(REQUEST_LEAVE, { w: ws.workspaceId, input: { leaveTypeId, startDate: '2027-04-05', endDate: '2027-04-06' } })).requestLeave.id;
    // The second workspace's admin doesn't see or decide on someone who isn't in it…
    expect((await onlySecondAdmin.data<{ leaveRequests: { items: { id: string }[] } }>(QUEUE, { w: second })).leaveRequests.items.map((r) => r.id)).not.toContain(theirs);
    expect((await onlySecondAdmin.error(DECIDE, { w: second, r: theirs })).code).toBe('NOT_FOUND');
    // …but does for someone who is, whichever workspace they asked from.
    const bothRequests = (await both.data<{ myLeaveRequests: { id: string }[] }>(MY_LEAVE, { w: second })).myLeaveRequests;
    expect((await onlySecondAdmin.data<{ decideLeaveRequest: { status: string } }>(DECIDE, { w: second, r: bothRequests[0]!.id })).decideLeaveRequest.status).toBe('approved');
    // The organization's owner decides for anyone in it.
    expect((await ws.owner.data<{ decideLeaveRequest: { status: string } }>(DECIDE, { w: second, r: theirs })).decideLeaveRequest.status).toBe('approved');
  });

  it('keeps one profile per person, shown in each of their workspaces', async () => {
    await ws.owner.data(UPSERT_PROFILE, { w: ws.workspaceId, u: both.id, input: { jobTitle: 'Staff engineer' } });
    const seen = (await onlySecondAdmin.data<{ employees: { userId: string; jobTitle: string | null }[] }>(EMPLOYEES, { w: second })).employees.find((e) => e.userId === both.id);
    expect(seen?.jobTitle).toBe('Staff engineer');
  });

  it('keeps another organization’s HR out, even straight in SQL', async () => {
    const other = await createWorkspace('Other HR owner', 'Other HR');
    const pool = runtimeDatabase();
    try {
      const seen = await withScope(pool, { workspaceId: other.workspaceId, userId: other.owner.id }, async (client) => ({
        departments: (await client.query<{ organization_id: string }>('SELECT organization_id FROM department')).rows,
        holidays: (await client.query('SELECT 1 FROM holiday')).rowCount,
        requests: (await client.query('SELECT 1 FROM leave_request')).rowCount,
      }));
      expect(seen.departments.every((row) => row.organization_id === other.organizationId)).toBe(true);
      expect(seen.holidays).toBe(0);
      expect(seen.requests).toBe(0);
      await expect(
        withScope(pool, { workspaceId: other.workspaceId, userId: other.owner.id }, (client) =>
          client.query(`INSERT INTO holiday (organization_id, day, name) VALUES ($1, '2027-05-05', 'Sneaky')`, [ws.organizationId]),
        ),
      ).rejects.toThrow(/row-level security/);
    } finally {
      await pool.end();
    }
  });
});
