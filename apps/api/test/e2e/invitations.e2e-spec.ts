import { beforeAll, describe, expect, it } from 'vitest';
import { PASSWORD, TestUser } from './support/api-client.js';
import { addMember, createWorkspace, type WorkspaceFixture } from './support/fixtures.js';
import { messagesTo } from './support/mailbox.js';
import { INVITATION_SUBJECT, invitationFor, invitationTokenFromEmail } from './support/organizations.js';

const INVITE_MEMBER = 'mutation($w: ID!, $e: String!, $r: ID!) { inviteMember(workspaceId: $w, email: $e, roleId: $r) { message } }';
const WS_INVITATIONS = 'query($w: ID!) { workspaceInvitations(workspaceId: $w) { id email state workspaceRoleName } }';
const RESEND = 'mutation($w: ID!, $i: ID!) { resendWorkspaceInvitation(workspaceId: $w, invitationId: $i) { id state } }';
const REVOKE = 'mutation($w: ID!, $i: ID!) { revokeWorkspaceInvitation(workspaceId: $w, invitationId: $i) { id state } }';
const PREVIEW = 'query($t: String!) { invitation(token: $t) { organizationName workspaceName email state hasAccount } }';
const ACCEPT = 'mutation($t: String!) { acceptInvitation(token: $t) { organizationId workspaceId } }';
const INVITE_ORG = 'mutation($o: ID!, $input: InviteInput!) { inviteToOrganization(organizationId: $o, input: $input) { id email organizationRole } }';
const MEMBERS = 'query($w: ID!) { members(workspaceId: $w) { email roleName } }';
const MY_ORGS = '{ organizations { id role } }';
const SIGN_IN_OPTIONS = '{ signInOptions { signUp } }';

/** Signs up as `email` from the invitation link, the way the web app does. */
async function signUpWith(user: TestUser, token: string | null): Promise<Response> {
  return user.auth('sign-up/email', { name: user.name, email: user.email, password: PASSWORD, callbackURL: '/' }, token ? { 'x-invitation-token': token } : {});
}

/** A5: accounts are invite-only; invitations come from a workspace's Members page or the organization. */
describe('invitations', () => {
  let ws: WorkspaceFixture;

  beforeAll(async () => {
    ws = await createWorkspace('Inviting owner', 'Invite workspace');
  });

  it('refuses an account without an invitation, or without its link', async () => {
    const anonymous = new TestUser('Anonymous');
    expect((await anonymous.data<{ signInOptions: { signUp: string } }>(SIGN_IN_OPTIONS)).signInOptions.signUp).toBe('invite');
    const refused = await signUpWith(anonymous, null);
    expect(refused.status).toBe(403);
    expect(((await refused.json()) as { code: string }).code).toBe('INVITATION_REQUIRED');

    // Invited, but signing up without the link's token (someone who only knows the address)…
    const invited = new TestUser('Invited');
    const token = await invitationFor(invited.email);
    expect((await signUpWith(invited, null)).status).toBe(403);
    // …or with another invitation's token, doesn't work.
    expect((await signUpWith(invited, await invitationFor(new TestUser('Someone else').email))).status).toBe(403);
    expect((await signUpWith(invited, token)).status).toBe(200);
  });

  it('adds someone with an account at once, and invites anyone else, with the same answer', async () => {
    const existing = await TestUser.signUp('Has account');
    const newcomer = new TestUser('Newcomer');
    const added = (await ws.owner.data<{ inviteMember: { message: string } }>(INVITE_MEMBER, { w: ws.workspaceId, e: existing.email, r: ws.roles.Member })).inviteMember;
    const invited = (await ws.owner.data<{ inviteMember: { message: string } }>(INVITE_MEMBER, { w: ws.workspaceId, e: newcomer.email, r: ws.roles.Admin })).inviteMember;
    expect(added.message).toBe(invited.message);

    const members = (await ws.owner.data<{ members: { email: string }[] }>(MEMBERS, { w: ws.workspaceId })).members.map((member) => member.email);
    expect(members).toContain(existing.email);
    expect(members).not.toContain(newcomer.email);
    expect((await existing.data<{ organizations: { id: string; role: string }[] }>(MY_ORGS)).organizations).toContainEqual({ id: ws.organizationId, role: 'member' });

    const pending = (await ws.owner.data<{ workspaceInvitations: { email: string; state: string; workspaceRoleName: string }[] }>(WS_INVITATIONS, { w: ws.workspaceId })).workspaceInvitations;
    expect(pending).toEqual([expect.objectContaining({ email: newcomer.email.toLowerCase(), state: 'open', workspaceRoleName: 'Admin' })]);
    expect(messagesTo(existing.email, INVITATION_SUBJECT)).toHaveLength(0);
  });

  it('shows the link publicly, creates the account from it, and joins on accepting, once', async () => {
    const newcomer = new TestUser('Joiner');
    await ws.owner.data(INVITE_MEMBER, { w: ws.workspaceId, e: newcomer.email, r: ws.roles.Admin });
    const token = await invitationTokenFromEmail(newcomer.email);

    const preview = (await new TestUser('Visitor').data<{ invitation: Record<string, unknown> }>(PREVIEW, { t: token })).invitation;
    expect(preview).toMatchObject({ workspaceName: 'Invite workspace', email: newcomer.email.toLowerCase(), state: 'open', hasAccount: false });
    expect((await new TestUser('Visitor').data<{ invitation: unknown }>(PREVIEW, { t: 'x'.repeat(43) })).invitation).toBeNull();

    expect((await signUpWith(newcomer, token)).status).toBe(200);
    // Someone else, signed in, can't use the link.
    const other = await TestUser.signUp('Not invited');
    expect((await other.error(ACCEPT, { t: token })).message).toMatch(/This invitation is for/);

    const accepted = (await newcomer.data<{ acceptInvitation: { organizationId: string; workspaceId: string } }>(ACCEPT, { t: token })).acceptInvitation;
    expect(accepted).toEqual({ organizationId: ws.organizationId, workspaceId: ws.workspaceId });
    const member = (await ws.owner.data<{ members: { email: string; roleName: string }[] }>(MEMBERS, { w: ws.workspaceId })).members.find((row) => row.email === newcomer.email);
    expect(member?.roleName).toBe('Admin');
    expect((await newcomer.data<{ organizations: { id: string }[] }>(MY_ORGS)).organizations.map((org) => org.id)).toContain(ws.organizationId);
    // Single use.
    expect((await newcomer.error(ACCEPT, { t: token })).message).toMatch(/already used/);
    expect((await new TestUser('Late').data<{ invitation: { state: string } }>(PREVIEW, { t: token })).invitation.state).toBe('accepted');
  });

  it('resends with a new link (the old one stops working) and revokes', async () => {
    const person = new TestUser('Resent');
    await ws.owner.data(INVITE_MEMBER, { w: ws.workspaceId, e: person.email, r: ws.roles.Member });
    const first = await invitationTokenFromEmail(person.email);
    const [open] = (await ws.owner.data<{ workspaceInvitations: { id: string; email: string }[] }>(WS_INVITATIONS, { w: ws.workspaceId })).workspaceInvitations.filter(
      (invitation) => invitation.email === person.email.toLowerCase(),
    );
    const resent = (await ws.owner.data<{ resendWorkspaceInvitation: { id: string; state: string } }>(RESEND, { w: ws.workspaceId, i: open!.id })).resendWorkspaceInvitation;
    const second = await invitationTokenFromEmail(person.email, 2);
    expect(second).not.toBe(first);
    expect((await signUpWith(person, first)).status).toBe(403);

    await ws.owner.data(REVOKE, { w: ws.workspaceId, i: resent.id });
    expect((await signUpWith(person, second)).status).toBe(403);
    expect((await ws.owner.error(REVOKE, { w: ws.workspaceId, i: resent.id })).message).toMatch(/no longer open/);
  });

  it('is only for people who manage members or run the organization', async () => {
    const member = await TestUser.signUp('Plain member');
    await addMember(ws, member, 'Member');
    expect((await member.error(INVITE_MEMBER, { w: ws.workspaceId, e: 'x@example.com', r: ws.roles.Member })).code).toBe('FORBIDDEN');
    expect((await member.error(WS_INVITATIONS, { w: ws.workspaceId })).code).toBe('FORBIDDEN');

    const stranger = await TestUser.signUp('Invite stranger');
    expect((await stranger.error(INVITE_ORG, { o: ws.organizationId, input: { email: 'x@example.com' } })).code).toBe('NOT_FOUND');
    // The organization's owner invites into it (only owners invite owners).
    const invited = (await ws.owner.data<{ inviteToOrganization: { organizationRole: string } }>(INVITE_ORG, { o: ws.organizationId, input: { email: 'boss@example.com', organizationRole: 'owner' } }))
      .inviteToOrganization;
    expect(invited.organizationRole).toBe('owner');
  });
});
