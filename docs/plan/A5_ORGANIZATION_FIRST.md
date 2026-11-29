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

### Phase 1: invite-only accounts and the platform admin
- [ ] `invitation` table (organization, optional workspace + role, email, org role, token hash,
      inviter, expiry, accepted/revoked), forced RLS (platform scope or the organization's admins)
- [ ] Sign-up refused unless the email has a live invitation: email sign-up, GitHub, and SSO
      outside an organization's verified domain (one Better Auth `databaseHooks.user.create` gate);
      `SIGN_UP_MODE=invite` (default) or `open` (development and tests only, refused in production)
- [ ] Invitation emails with a single-use, expiring link (`/invite/:token`); accepting creates the
      account (or, for an existing account, signs in) and joins the organization (+ workspace)
- [ ] Invite from the organization page and the workspace Members page (replaces "add an existing
      account"); list, resend and revoke pending invitations
- [ ] Sign-up page: only reachable with an invitation; otherwise "TaskFlow is invite-only"
- [ ] `admin:bootstrap <email>` CLI: creates the platform admin's account (set-password link)
- [ ] Platform admin console: Organizations (create with a first owner invitation, rename, see
      workspaces and members, delete), invitations across the platform
- [ ] Tests: invite-only sign-up (email, GitHub, SSO), invitation lifecycle, platform admin

### Phase 2: everything under an organization
- [ ] Backfill: each workspace without an organization gets one (named after it, owned by its
      owner); `workspace.organization_id` becomes NOT NULL
- [ ] Only the platform admin creates organizations; organization owners/admins create workspaces
      in their organization (onboarding no longer offers "create a workspace" to everyone)
- [ ] Organization owners/admins administer every workspace of their organization
- [ ] An organization home (`/o/:organizationId`): workspaces, people, invitations, settings, SSO
- [ ] Admin console: organization column and filters for workspaces and users

### Phase 3: HR per organization
- [ ] Migrate `department`, `employee_profile`, `leave_type`, `leave_request`, `leave_balance`,
      `attendance_shift` from `workspace_id` to `organization_id` (merge same-named departments and
      leave types across an organization's workspaces), forced RLS on `app_can_access_org`
- [ ] Holiday calendar per organization; leave days skip holidays
- [ ] Organization-level HR permissions (owners/admins: HR admin; managers approve their reports)
- [ ] People pages read the organization's HR from any of its workspaces; dashboards/team layouts
      keep their department links
- [ ] RLS start-up check and e2e cover `organization_id` tables
