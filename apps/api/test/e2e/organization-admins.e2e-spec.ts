import { beforeAll, describe, expect, it } from 'vitest';
import { TestUser } from './support/api-client.js';
import { createWorkspace, type WorkspaceFixture } from './support/fixtures.js';
import { makePlatformAdmin } from './support/organizations.js';

const ADD = 'mutation($o: ID!, $e: String!, $r: String!) { addOrganizationMember(organizationId: $o, email: $e, role: $r) { userId role } }';
const ROLE = 'mutation($o: ID!, $u: String!, $r: String!) { setOrganizationMemberRole(organizationId: $o, userId: $u, role: $r) { userId role } }';
const WORKSPACE = 'query($w: ID!) { workspace(workspaceId: $w) { id roleName permissions } }';
const WORKSPACES = '{ workspaces { id roleName } }';
const CREATE_SPACE = 'mutation($w: ID!, $n: String!) { createSpace(workspaceId: $w, input: { name: $n }) { id } }';
const CREATE_WORKSPACE = 'mutation($input: CreateWorkspaceInput!) { createWorkspace(input: $input) { id roleName } }';
const AUDIT = 'query($w: ID!) { workspaceAuditLog(workspaceId: $w, action: "organization_admin.") { items { action actorId } } }';
const ORG = 'query($o: ID!) { organization(organizationId: $o) { id name role } }';
const ADMIN_WORKSPACES = 'query($o: ID) { adminWorkspaces(organizationId: $o) { total items { id organizationId organizationName } } }';
const ADMIN_USERS = 'query($o: ID) { adminUsers(organizationId: $o, pageSize: 100) { items { id organizationNames } } }';

/** A5 phase 2: an organization's owners and admins run every workspace in it; the platform admin runs every organization. */
describe('organization admins', () => {
  let ws: WorkspaceFixture;
  let orgAdmin: TestUser;
  let orgMember: TestUser;

  beforeAll(async () => {
    ws = await createWorkspace('Org runner', 'Run by the org');
    orgAdmin = await TestUser.signUp('Org admin, no membership');
    orgMember = await TestUser.signUp('Org member, no membership');
    await ws.owner.data(ADD, { o: ws.organizationId, e: orgAdmin.email, r: 'admin' });
    await ws.owner.data(ADD, { o: ws.organizationId, e: orgMember.email, r: 'member' });
  });

  it('lets owners and admins of the organization into all its workspaces, and members of it into none', async () => {
    const seen = (await orgAdmin.data<{ workspace: { roleName: string; permissions: string[] } }>(WORKSPACE, { w: ws.workspaceId })).workspace;
    expect(seen.roleName).toBe('Organization admin');
    expect(seen.permissions).toContain('workspace.manage');
    expect((await orgAdmin.data<{ workspaces: { id: string; roleName: string }[] }>(WORKSPACES)).workspaces).toContainEqual({ id: ws.workspaceId, roleName: 'Organization admin' });

    expect((await orgMember.error(WORKSPACE, { w: ws.workspaceId })).code).toBe('NOT_FOUND');
    expect((await orgMember.data<{ workspaces: { id: string }[] }>(WORKSPACES)).workspaces.map((w) => w.id)).not.toContain(ws.workspaceId);
  });

  it('records their writes in the workspace, as it does the platform admin’s', async () => {
    await orgAdmin.data(CREATE_SPACE, { w: ws.workspaceId, n: 'Org-run space' });
    const { workspaceAuditLog } = await ws.owner.data<{ workspaceAuditLog: { items: { action: string; actorId: string }[] } }>(AUDIT, { w: ws.workspaceId });
    expect(workspaceAuditLog.items).toContainEqual({ action: 'organization_admin.workspace_write', actorId: orgAdmin.id });
  });

  it('starts new workspaces in the organization', async () => {
    const created = (await orgAdmin.data<{ createWorkspace: { id: string } }>(CREATE_WORKSPACE, { input: { name: 'Second team', organizationId: ws.organizationId } })).createWorkspace;
    // The owner of the organization runs it too, without being a member.
    expect((await ws.owner.data<{ workspace: { roleName: string } }>(WORKSPACE, { w: created.id })).workspace.roleName).toBe('Organization owner');
    // A plain member of the organization can't start one.
    expect((await orgMember.error(CREATE_WORKSPACE, { input: { name: 'Nope', organizationId: ws.organizationId } })).code).toBe('FORBIDDEN');
  });

  it('takes the access away at once when the role goes', async () => {
    await ws.owner.data(ROLE, { o: ws.organizationId, u: orgAdmin.id, r: 'member' });
    expect((await orgAdmin.error(WORKSPACE, { w: ws.workspaceId })).code).toBe('NOT_FOUND');
    await ws.owner.data(ROLE, { o: ws.organizationId, u: orgAdmin.id, r: 'admin' });
    expect((await orgAdmin.data<{ workspace: { id: string } }>(WORKSPACE, { w: ws.workspaceId })).workspace.id).toBe(ws.workspaceId);
  });

  it('gives the platform admin every organization, and organization columns and filters in the console', async () => {
    const platform = await TestUser.signUp('Platform admin, phase 2');
    await makePlatformAdmin(platform.id);
    expect((await platform.data<{ organization: { role: string } }>(ORG, { o: ws.organizationId })).organization.role).toBe('owner');
    expect((await orgMember.error(ADMIN_WORKSPACES, { o: ws.organizationId })).code).toBe('NOT_FOUND');

    const workspaces = (await platform.data<{ adminWorkspaces: { total: number; items: { organizationId: string; organizationName: string }[] } }>(ADMIN_WORKSPACES, { o: ws.organizationId })).adminWorkspaces;
    expect(workspaces.total).toBe(2);
    expect(workspaces.items.every((item) => item.organizationId === ws.organizationId && item.organizationName === 'Run by the org org')).toBe(true);

    const people = (await platform.data<{ adminUsers: { items: { id: string; organizationNames: string[] }[] } }>(ADMIN_USERS, { o: ws.organizationId })).adminUsers.items;
    expect(people.map((person) => person.id).sort()).toEqual([ws.owner.id, orgAdmin.id, orgMember.id].sort());
    expect(people.find((person) => person.id === orgMember.id)?.organizationNames).toEqual(['Run by the org org']);
  });
});
