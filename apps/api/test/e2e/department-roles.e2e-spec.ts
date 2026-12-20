import { beforeAll, describe, expect, it } from 'vitest';
import { TestUser } from './support/api-client.js';
import { runtimeDatabase, withScope } from './support/database.js';
import { addMember, createWorkspace, type WorkspaceFixture } from './support/fixtures.js';

const CREATE_DEPARTMENT = 'mutation($w: ID!, $n: String!) { createDepartment(workspaceId: $w, input: { name: $n }) { id } }';
const UPSERT_PROFILE = 'mutation($w: ID!, $u: ID!, $d: ID) { upsertEmployeeProfile(workspaceId: $w, userId: $u, input: { departmentId: $d }) { departmentId } }';
const CREATE_POLICY = 'mutation($w: ID!, $input: SavePolicyInput!) { createPolicy(workspaceId: $w, input: $input) { id } }';
const CREATE_ROLE = 'mutation($w: ID!, $input: CreateRoleInput!) { createRole(workspaceId: $w, input: $input) { id } }';
const ATTACH = 'mutation($w: ID!, $r: ID!, $p: String!) { attachRolePolicy(workspaceId: $w, roleId: $r, policy: $p) { id } }';
const MEMBERS = 'query($w: ID!) { members(workspaceId: $w) { userId email } }';
const DEPARTMENT_ROLES = 'query($w: ID!, $d: ID!) { departmentRoles(workspaceId: $w, departmentId: $d) { roleId roleName } }';
const GRANT = 'mutation($w: ID!, $d: ID!, $r: ID!) { grantDepartmentRole(workspaceId: $w, departmentId: $d, roleId: $r) { roleId roleName } }';
const REVOKE = 'mutation($w: ID!, $d: ID!, $r: ID!) { revokeDepartmentRole(workspaceId: $w, departmentId: $d, roleId: $r) { roleId } }';

/** Can this user read other members' emails? Only roles granted the member.email field can. */
const seesEmails = async (user: TestUser, workspaceId: string) =>
  (await user.data<{ members: { email: string | null }[] }>(MEMBERS, { w: workspaceId })).members.some((member) => member.email !== null);

/** Group access (D-dept): a role granted to a department is inherited by its members. */
describe('Department-based access control', () => {
  let ws: WorkspaceFixture;
  let engineer: TestUser; // in the Engineering department
  let marketer: TestUser; // in a different department
  let admin: TestUser; // manages roles but is not an owner
  let engineering: string;
  let marketing: string;
  let coordinatorRole: string; // a custom role that can read member emails

  beforeAll(async () => {
    ws = await createWorkspace('Dept owner');
    engineer = await TestUser.signUp('Dept engineer');
    marketer = await TestUser.signUp('Dept marketer');
    admin = await TestUser.signUp('Dept admin');
    await addMember(ws, engineer, 'Member');
    await addMember(ws, marketer, 'Member');
    await addMember(ws, admin, 'Admin');

    engineering = (await ws.owner.data<{ createDepartment: { id: string } }>(CREATE_DEPARTMENT, { w: ws.workspaceId, n: 'Engineering' })).createDepartment.id;
    marketing = (await ws.owner.data<{ createDepartment: { id: string } }>(CREATE_DEPARTMENT, { w: ws.workspaceId, n: 'Marketing' })).createDepartment.id;
    await ws.owner.data(UPSERT_PROFILE, { w: ws.workspaceId, u: engineer.id, d: engineering });
    await ws.owner.data(UPSERT_PROFILE, { w: ws.workspaceId, u: marketer.id, d: marketing });

    const policy = (await ws.owner.data<{ createPolicy: { id: string } }>(CREATE_POLICY, {
      w: ws.workspaceId,
      input: { name: 'Read emails', description: 'Coordinators', document: { statements: [{ effect: 'allow', fields: ['member.email'] }] } },
    })).createPolicy.id;
    coordinatorRole = (await ws.owner.data<{ createRole: { id: string } }>(CREATE_ROLE, { w: ws.workspaceId, input: { name: 'Coordinator', permissions: [] } })).createRole.id;
    await ws.owner.data(ATTACH, { w: ws.workspaceId, r: coordinatorRole, p: policy });
  });

  it('a role granted to a department is inherited by its members, and revoking it removes the access', async () => {
    // Baseline: a plain Member cannot read emails.
    expect(await seesEmails(engineer, ws.workspaceId)).toBe(false);

    await ws.owner.data(GRANT, { w: ws.workspaceId, d: engineering, r: coordinatorRole });
    expect(await seesEmails(engineer, ws.workspaceId)).toBe(true);

    // Someone in another department does not inherit it.
    expect(await seesEmails(marketer, ws.workspaceId)).toBe(false);

    await ws.owner.data(REVOKE, { w: ws.workspaceId, d: engineering, r: coordinatorRole });
    expect(await seesEmails(engineer, ws.workspaceId)).toBe(false);
  });

  it('lists a department’s granted roles for a role manager', async () => {
    await ws.owner.data(GRANT, { w: ws.workspaceId, d: engineering, r: coordinatorRole });
    const granted = (await admin.data<{ departmentRoles: { roleId: string; roleName: string }[] }>(DEPARTMENT_ROLES, { w: ws.workspaceId, d: engineering })).departmentRoles;
    expect(granted).toEqual([{ roleId: coordinatorRole, roleName: 'Coordinator' }]);
    await ws.owner.data(REVOKE, { w: ws.workspaceId, d: engineering, r: coordinatorRole });
  });

  it('refuses to grant a role whose access the caller does not already hold (no escalation)', async () => {
    // The Admin role lacks workspace.manage, so an admin cannot hand the Owner role to a department.
    expect((await admin.error(GRANT, { w: ws.workspaceId, d: engineering, r: ws.roles.Owner })).code).toBe('FORBIDDEN');
    expect((await admin.data<{ departmentRoles: unknown[] }>(DEPARTMENT_ROLES, { w: ws.workspaceId, d: engineering })).departmentRoles).toEqual([]);
  });

  it('needs roles.manage: a plain member cannot grant or even list department roles', async () => {
    expect((await engineer.error(DEPARTMENT_ROLES, { w: ws.workspaceId, d: engineering })).code).toBe('FORBIDDEN');
    expect((await engineer.error(GRANT, { w: ws.workspaceId, d: engineering, r: coordinatorRole })).code).toBe('FORBIDDEN');
  });

  it('row-level security shows a user only their own department’s grants (user scope)', async () => {
    await ws.owner.data(GRANT, { w: ws.workspaceId, d: engineering, r: coordinatorRole });
    const pool = runtimeDatabase();
    try {
      // The engineer, in user scope, sees the Engineering grant…
      const engineerSees = await withScope(pool, { userId: engineer.id }, (client) =>
        client.query<{ department_id: string }>('SELECT department_id FROM department_role'),
      );
      expect(engineerSees.rows.map((row) => row.department_id)).toEqual([engineering]);
      // …and the marketer, in another department, sees none of them.
      const marketerSees = await withScope(pool, { userId: marketer.id }, (client) => client.query('SELECT 1 FROM department_role'));
      expect(marketerSees.rowCount).toBe(0);
    } finally {
      await pool.end();
    }
    await ws.owner.data(REVOKE, { w: ws.workspaceId, d: engineering, r: coordinatorRole });
  });
});
