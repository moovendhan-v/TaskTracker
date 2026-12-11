# A5: Organization-first TaskFlow (invite-only, one platform admin, HR per organization)

A breaking change. Today anyone can sign up and start workspaces, organizations are optional, and
HR (leave, attendance, departments) lives in each workspace. After A5:

- **A company is an organization.** Every workspace belongs to exactly one organization; an
  organization has many workspaces.
- **Accounts are invite-only.** Nobody creates an account on their own: an organization owner or
  admin (or the platform admin) invites an email, and only that email can create an account, from
  the invitation link. GitHub and SSO sign-in can't create accounts either, except SSO for an
  organization's own verified domain (that is the organization's choice, like an invitation).
- **One platform admin role** (the existing `SUPER_ADMIN`) runs the platform: creates
  organizations and their first owner, sees and manages every organization, workspace and user,
  suspends people, and reads the audit log. Bootstrapped with a CLI that creates the account.
- **HR belongs to the organization:** departments, people profiles (job title, manager), leave
  types, leave requests and balances, attendance, and a new holiday calendar are shared across the
  organization's workspaces. Organization owners/admins manage HR; members request leave and
  clock in; managers and HR approve.

## Phases (one PR each, merged in order)

Phase 1 also did the start of Phase 2 that it needs: the backfill (every workspace gets an
organization), only the platform admin creating organizations, and moving a workspace between
organizations (owners or admins of both) instead of taking it out of one.

**Running it:** `SIGN_UP_MODE=invite` (default). Create the platform admin with
`pnpm --filter @taskflow/api admin:bootstrap you@company.com "Your Name"` (it emails a link to
choose a password), sign in, open **Admin → Organizations**, create a company and invite its
first owner. The owner invites everyone else from the organization page or a workspace's
Members page. `SIGN_UP_MODE=open` (development and demos only; refused in production) keeps
open sign-up, and each new account starts its own organization.

### Phase 1: invite-only accounts and the platform admin
- [x] `invitation` table (organization, optional workspace + role, email, org role, token hash,
      inviter, expiry, accepted/revoked), forced RLS (platform scope or the organization's admins)
- [x] Sign-up refused unless the email has a live invitation: email sign-up, GitHub, and SSO
      outside an organization's verified domain (one Better Auth `databaseHooks.user.create` gate);
      `SIGN_UP_MODE=invite` (default) or `open` (development and tests only, refused in production)
- [x] Invitation emails with a single-use, expiring link (`/invite/:token`); accepting creates the
      account (or, for an existing account, signs in) and joins the organization (+ workspace)
- [x] Invite from the organization page and the workspace Members page (replaces "add an existing
      account"); list, resend and revoke pending invitations
- [x] Sign-up page: only reachable with an invitation; otherwise "TaskFlow is invite-only"
- [x] `admin:bootstrap <email>` CLI: creates the platform admin's account (set-password link); with `ADMIN_PASSWORD` set (as `scripts/prod.sh admin` does) it uses that password instead
- [x] Platform admin console: Organizations (create with a first owner invitation, list with
      owners and sizes), invitations across the platform (resend, cancel). Rename, drill-in and
      delete from the console come with Phase 2's organization home.
- [x] Tests: invite-only email sign-up (token required), invitation lifecycle (preview, accept
      once, resend, revoke, permissions), platform admin creates organizations. GitHub sign-up
      goes through the same gate (a live invitation for the GitHub email).

### Phase 2: everything under an organization
- [x] Backfill: each workspace without an organization gets one (named after it, owned by its
      owner); `workspace.organization_id` becomes NOT NULL
- [x] Only the platform admin creates organizations; organization owners/admins create workspaces
      in their organization (onboarding no longer offers "create a workspace" to everyone)
- [x] Organization owners/admins administer every workspace of their organization (all
      permissions, member or not; held back by two-step rules like anyone; writes audited as
      `organization_admin.workspace_write`; listed in their workspace switcher; a role change
      counts at once)
- [x] An organization home (`/o/:organizationId`): workspaces (open any, start new ones),
      people, invitations, security (two-step, SSO, rename, delete), activity
- [x] Admin console: organization column and filters for workspaces and users; organization
      names open their home, where the platform admin acts as an owner
- [x] Onboarding by role: the platform admin goes to Admin → Organizations, owners/admins start
      a workspace in their organization (picking one if they run several), everyone else waits

### Phase 3: HR per organization
- [x] Migrate `department`, `employee_profile`, `leave_type`, `leave_request`, `leave_balance`,
      `attendance_shift` from `workspace_id` to `organization_id`: same-named departments and leave
      types merge into the oldest (profiles, requests, balances, team dashboards and team layouts
      follow), a person's duplicate profiles keep the newest, balances add up, one shift stays
      open. Forced RLS on `app_can_access_hr` (platform, the organization, or one of its
      workspaces). Leave requests keep the workspace they were asked in. Not reversible: back up
      first. A trigger keeps team dashboards and layouts on their organization's departments
- [x] Holiday calendar per organization (Leave types page); leave days skip holidays
- [x] Organization-level HR permissions: departments, leave types and holidays need hr.manage
      and an owner/admin of the organization; approvers (leave.approve) decide for the people of
      their workspace, owners/admins for anyone; HR corrects the shifts of its workspace's people
- [x] People pages read the organization's HR from any of its workspaces (each lists its own
      people; a person's time off, balance and profile are the same everywhere); dashboards/team
      layouts keep their department links
- [x] RLS start-up check and e2e cover `organization_id` tables
