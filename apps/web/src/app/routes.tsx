import { BusinessCalendarPage } from '@/modules/business-calendar/business-calendar-page';
import { ArchitectureAtlasPage } from '@/modules/architecture-atlas/architecture-atlas-page';
import { CompanyBrainPage } from '@/modules/company-brain/company-brain-page';
import { PullQueuePage, EnvironmentMapPage } from '@/modules/integrations';
import { BugTriagePage } from '@/modules/bugs';
import { MeetingMinutesPage } from '@/modules/ai';
import type { QueryClient } from '@tanstack/react-query';
import { createRootRouteWithContext, createRoute, createRouter, Outlet, redirect } from '@tanstack/react-router';
import { PreferencesEffects } from '@/core/preferences/preferences-effects';
import { preferencesQuery } from '@/core/preferences/use-preferences';
import { DocumentTitle } from '@/app/document-title';
import { ErrorState } from '@/components/common/error-state';
import { NotFoundPage } from '@/components/common/not-found-page';
import { FullPageSpinner } from '@/components/common/full-page-spinner';
import { fetchCurrentUser } from '@/core/api/current-user.api';
import { hasSession } from '@/core/auth/session';
import { queryKeys } from '@/lib/query-keys';
import { AdminAuditLogPage, AdminConfigurationPage, AdminLayout, AdminOrganizationsPage, AdminUsersPage, AdminWorkspacesPage } from '@/modules/admin';
import { WorkspaceAuditLogPage } from '@/modules/audit-log';
import { ForgotPasswordPage, InvitationPage, pendingInvitation, ResetPasswordPage, SecurityPage, SignInPage, SignUpPage, TwoFactorPage } from '@/modules/auth';
import { OrganizationHomePage, OrganizationPage, OrganizationsPage } from '@/modules/organizations';
import { OfficePage } from '@/modules/office';
import { DocumentsPage } from '@/modules/documents';
import { ChatMessageRedirect, ChatPage } from '@/modules/chat';
import { HomePage } from '@/modules/dashboard';
import { ApprovalsPage, AttendancePage, DepartmentsPage, DirectoryPage, LeaveTypesPage, TimeOffPage } from '@/modules/hr';
import { listsApi } from '@/modules/lists';
import { InboxPage } from '@/modules/inbox';
import { AppearancePage } from '@/modules/preferences';
import { tasksApi } from '@/modules/tasks';
import { MembersPage } from '@/modules/members';
import { isProjectView, MyTasksPage, ProjectPage } from '@/modules/projects';
import { AccessPage, RolesPage } from '@/modules/roles';
import { AiAssistantsCard, ConnectExtensionPage, ExtensionConnectionsCard, FeedbackPortalPage, PublicBugPage } from '@/modules/bugs';
import { SetupPage, setupNeeded } from '@/modules/setup';
import { SprintBoardPage } from '@/modules/sprints';
import { DailyLogPage, TimesheetsPage } from '@/modules/time';
import { preferencesQuery as preferences } from '@/core/preferences/use-preferences';
import { OnboardingPage, useWorkspaceUiStore, WorkspaceSettingsPage, workspacesApi } from '@/modules/workspaces';
import { WorkspaceLayout } from './layouts/workspace-layout';

interface RouterContext {
  queryClient: QueryClient;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: function RootLayout() {
    return (
      <>
        <DocumentTitle />
        <Outlet />
      </>
    );
  },
  errorComponent: ({ error, reset }) => <ErrorState error={error} onRetry={reset} />,
  pendingComponent: FullPageSpinner,
  notFoundComponent: NotFoundPage,
});

/* E6.3 public feedback: the portal and read-only report links, for anyone with the link (signed in or not). */
const feedbackPortalRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/f/$key',
  component: function FeedbackPortalRoute() {
    return <FeedbackPortalPage publicKey={feedbackPortalRoute.useParams().key} />;
  },
});
const trackingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/f/track/$token',
  component: function TrackingRoute() {
    return <PublicBugPage token={trackingRoute.useParams().token} />;
  },
});
const sharedBugRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/s/$token',
  component: function SharedBugRoute() {
    return <PublicBugPage token={sharedBugRoute.useParams().token} />;
  },
});

/* A5: an invitation link. Signed in or not: it leads to creating the account, or accepts it. */
const invitationRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/invite/$token',
  component: function InvitationRoute() {
    return <InvitationPage token={invitationRoute.useParams().token} />;
  },
});

/**
 * First-run wizard for a fresh appliance (AMI / on-prem): shown only while the instance has no
 * platform admin. Gated server-side by a one-time token, so the route itself is public.
 */
const setupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/setup',
  beforeLoad: async ({ context }) => {
    if (!(await setupNeeded(context.queryClient))) throw redirect({ to: '/' });
  },
  component: SetupPage,
});

/* Public pages: signed-in users are sent into the app. */
const publicLayout = createRoute({
  getParentRoute: () => rootRoute,
  id: 'public',
  beforeLoad: async ({ location, context }) => {
    if (await setupNeeded(context.queryClient)) throw redirect({ to: '/setup' });
    if (location.pathname !== '/reset-password' && (await hasSession(context.queryClient))) throw redirect({ to: '/' });
  },
  component: Outlet,
});

const signInRoute = createRoute({ getParentRoute: () => publicLayout, path: '/sign-in', component: SignInPage });
const signUpRoute = createRoute({ getParentRoute: () => publicLayout, path: '/sign-up', component: SignUpPage });
const forgotPasswordRoute = createRoute({ getParentRoute: () => publicLayout, path: '/forgot-password', component: ForgotPasswordPage });
// The second sign-in step (A4); the server only accepts a code after the password step succeeded.
const twoFactorRoute = createRoute({ getParentRoute: () => publicLayout, path: '/two-factor', component: TwoFactorPage });
const resetPasswordRoute = createRoute({
  getParentRoute: () => publicLayout,
  path: '/reset-password',
  validateSearch: (search: Record<string, unknown>): { token?: string } => ({
    token: typeof search.token === 'string' && search.token.length <= 256 ? search.token : undefined,
  }),
  component: function ResetPasswordRoute() {
    const { token } = resetPasswordRoute.useSearch();
    return <ResetPasswordPage token={token} />;
  },
});

/* Everything below needs a session. The API checks again on every request. */
const appLayout = createRoute({
  getParentRoute: () => rootRoute,
  id: 'app',
  beforeLoad: async ({ context }) => {
    if (await setupNeeded(context.queryClient)) throw redirect({ to: '/setup' });
    if (!(await hasSession(context.queryClient))) throw redirect({ to: '/sign-in' });
    // Preferences shape the whole layout, so load them with the session rather than after first paint.
    await context.queryClient.prefetchQuery(preferencesQuery);
  },
  component: function AppLayout() {
    return (
      <>
        <PreferencesEffects />
        <Outlet />
      </>
    );
  },
});

const indexRoute = createRoute({
  getParentRoute: () => appLayout,
  path: '/',
  beforeLoad: async ({ context }) => {
    // Just signed in or created the account from an invitation link (A5): accept it first.
    const invitation = pendingInvitation();
    if (invitation) throw redirect({ to: '/invite/$token', params: { token: invitation } });
    const workspaces = await context.queryClient.ensureQueryData({ queryKey: queryKeys.workspaces, queryFn: workspacesApi.list });
    const last = useWorkspaceUiStore.getState().lastWorkspaceId;
    const target = workspaces.find((workspace) => workspace.id === last) ?? workspaces[0];
    if (!target) {
      // An admin without personal memberships can choose from the platform directory.
      const me = await context.queryClient.ensureQueryData({ queryKey: queryKeys.me, queryFn: fetchCurrentUser });
      if (me.platformRole === 'SUPER_ADMIN') throw redirect({ to: '/admin/workspaces' });
      throw redirect({ to: '/onboarding' });
    }
    throw redirect({ to: '/w/$workspaceId', params: { workspaceId: target.id } });
  },
});

/* A5: an organization's home, outside any workspace. The API answers NOT_FOUND to people outside it. */
const organizationHomeRoute = createRoute({
  getParentRoute: () => appLayout,
  path: '/o/$organizationId',
  beforeLoad: ({ params }) => {
    if (!UUID.test(params.organizationId)) throw redirect({ to: '/' });
  },
  component: function OrganizationHomeRoute() {
    return <OrganizationHomePage organizationId={organizationHomeRoute.useParams().organizationId} />;
  },
});

const onboardingRoute = createRoute({ getParentRoute: () => appLayout, path: '/onboarding', component: OnboardingPage });

/* Where the browser extension sends you to connect (E6.3). Signed-in only; carries a PKCE challenge, never a secret. */
const connectExtensionRoute = createRoute({
  getParentRoute: () => appLayout,
  path: '/extension/connect',
  validateSearch: (search: Record<string, unknown>): { challenge?: string; name?: string } => ({
    challenge: typeof search.challenge === 'string' ? search.challenge.slice(0, 64) : undefined,
    name: typeof search.name === 'string' ? search.name.slice(0, 80) : undefined,
  }),
  component: function ConnectExtensionRoute() {
    const { challenge, name } = connectExtensionRoute.useSearch();
    return <ConnectExtensionPage challenge={challenge} name={name} />;
  },
});

/* Platform admin console. Hidden from other users here; enforced by the API (404 for non-admins). */
const adminRoute = createRoute({
  getParentRoute: () => appLayout,
  path: '/admin',
  beforeLoad: async ({ context }) => {
    const me = await context.queryClient.ensureQueryData({ queryKey: queryKeys.me, queryFn: fetchCurrentUser });
    if (me.platformRole !== 'SUPER_ADMIN') throw redirect({ to: '/' });
  },
  component: AdminLayout,
});
const adminIndexRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/admin/organizations' });
  },
});
const adminOrganizationsRoute = createRoute({ getParentRoute: () => adminRoute, path: '/organizations', component: AdminOrganizationsPage });
const adminUsersRoute = createRoute({ getParentRoute: () => adminRoute, path: '/users', component: AdminUsersPage });
const adminWorkspacesRoute = createRoute({ getParentRoute: () => adminRoute, path: '/workspaces', component: AdminWorkspacesPage });
const adminAuditRoute = createRoute({ getParentRoute: () => adminRoute, path: '/audit-log', component: AdminAuditLogPage });
const adminSettingsRoute = createRoute({ getParentRoute: () => adminRoute, path: '/settings', component: AdminConfigurationPage });
// The console requires two-step sign-in, and a new platform admin may have no workspace to reach /w/$id/security from.
const adminSecurityRoute = createRoute({ getParentRoute: () => adminRoute, path: '/security', component: () => <SecurityPage /> });

/** `?task=<id>` opens a task over any workspace page. */
const taskSearch = (search: Record<string, unknown>): { task?: string } => ({
  task: typeof search.task === 'string' && UUID.test(search.task) ? search.task : undefined,
});

const workspaceRoute = createRoute({
  getParentRoute: () => appLayout,
  path: '/w/$workspaceId',
  validateSearch: taskSearch,
  beforeLoad: async ({ context, params }) => {
    if (!UUID.test(params.workspaceId)) throw redirect({ to: '/' });
    try {
      await context.queryClient.ensureQueryData({
        queryKey: queryKeys.workspace(params.workspaceId),
        queryFn: () => workspacesApi.get(params.workspaceId),
      });
    } catch {
      useWorkspaceUiStore.getState().setLastWorkspaceId(null);
      throw redirect({ to: '/' });
    }
    useWorkspaceUiStore.getState().setLastWorkspaceId(params.workspaceId);
  },
  component: function WorkspaceRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    const { task } = workspaceRoute.useSearch();
    return <WorkspaceLayout workspaceId={workspaceId} openTaskId={task} />;
  },
});

const workspaceHomeRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/',
  component: function WorkspaceHomeRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    return <HomePage workspaceId={workspaceId} />;
  },
});

/** Old list links open the list's project, narrowed to that list. */
const listRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/l/$listId',
  beforeLoad: async ({ context, params, search }) => {
    const lists = await context.queryClient.ensureQueryData({ queryKey: queryKeys.lists(params.workspaceId), queryFn: () => listsApi.list(params.workspaceId) });
    const list = lists.find((item) => item.id === params.listId);
    if (!list) throw redirect({ to: '/w/$workspaceId', params: { workspaceId: params.workspaceId } });
    const { defaultTaskView } = await context.queryClient.ensureQueryData(preferences);
    throw redirect({ to: '/w/$workspaceId/p/$spaceId/$view', params: { workspaceId: params.workspaceId, spaceId: list.spaceId, view: defaultTaskView }, search: { list: list.id, task: search.task } });
  },
});

const meetingRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/p/$spaceId/meeting-minutes',
  component: function SpaceMeetingMinutes() {
    const { workspaceId, spaceId } = meetingRoute.useParams();
    return <MeetingMinutesPage key={spaceId} workspaceId={workspaceId} spaceId={spaceId} />;
  },
});

const projectRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/p/$spaceId/$view',
  validateSearch: (search: Record<string, unknown>): { list?: string } => ({
    list: typeof search.list === 'string' && UUID.test(search.list) ? search.list : undefined,
  }),
  beforeLoad: ({ params }) => {
    if (!UUID.test(params.spaceId) || !isProjectView(params.view)) throw redirect({ to: '/w/$workspaceId', params: { workspaceId: params.workspaceId } });
  },
  component: function ProjectRoute() {
    const { workspaceId, spaceId, view } = projectRoute.useParams();
    const { list } = projectRoute.useSearch();
    return isProjectView(view) ? <ProjectPage key={spaceId} workspaceId={workspaceId} spaceId={spaceId} view={view} listId={list} /> : null;
  },
});

const projectIndexRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/p/$spaceId',
  beforeLoad: async ({ context, params }) => {
    const { defaultTaskView } = await context.queryClient.ensureQueryData(preferences);
    throw redirect({ to: '/w/$workspaceId/p/$spaceId/$view', params: { ...params, view: defaultTaskView } });
  },
});

/** A stable link to one task (used by notifications): opens it in its list. */
const taskLinkRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/t/$taskId',
  beforeLoad: async ({ context, params }) => {
    const home = redirect({ to: '/w/$workspaceId', params: { workspaceId: params.workspaceId } });
    if (!UUID.test(params.taskId)) throw home;
    const task = await context.queryClient
      .ensureQueryData({ queryKey: queryKeys.task(params.workspaceId, params.taskId), queryFn: () => tasksApi.get(params.workspaceId, params.taskId) })
      .catch(() => null);
    if (!task) throw home;
    const { defaultTaskView } = await context.queryClient.ensureQueryData(preferences);
    throw redirect({ to: '/w/$workspaceId/p/$spaceId/$view', params: { workspaceId: params.workspaceId, spaceId: task.spaceId, view: defaultTaskView }, search: { task: task.id } });
  },
});

/** Old sprint links open the project's Sprints tab. */
const sprintsRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/s/$spaceId/sprints',
  beforeLoad: ({ params }) => {
    throw redirect({ to: '/w/$workspaceId/p/$spaceId/$view', params: { ...params, view: 'sprints' } });
  },
});

const sprintBoardRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/sprints/$sprintId',
  component: function SprintBoardRoute() {
    const { workspaceId, sprintId } = sprintBoardRoute.useParams();
    return <SprintBoardPage key={sprintId} workspaceId={workspaceId} sprintId={sprintId} />;
  },
});

const documentsRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/docs',
  component: function DocumentsRoute() {
    return <DocumentsPage workspaceId={workspaceRoute.useParams().workspaceId} documentId={undefined} />;
  },
});

const documentRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/docs/$documentId',
  beforeLoad: ({ params }) => {
    if (!UUID.test(params.documentId)) throw redirect({ to: '/w/$workspaceId/docs', params: { workspaceId: params.workspaceId } });
  },
  component: function DocumentRoute() {
    const { workspaceId, documentId } = documentRoute.useParams();
    return <DocumentsPage workspaceId={workspaceId} documentId={documentId} />;
  },
});

const chatSearch = (search: Record<string, unknown>): { thread?: string } => ({
  thread: typeof search.thread === 'string' && UUID.test(search.thread) ? search.thread : undefined,
});

const officeRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/office',
  component: function OfficeRoute() {
    return <OfficePage workspaceId={workspaceRoute.useParams().workspaceId} />;
  },
});

const chatRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/chat',
  component: function ChatRoute() {
    return <ChatPage workspaceId={workspaceRoute.useParams().workspaceId} channelId={undefined} threadId={undefined} />;
  },
});

const chatChannelRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/chat/$channelId',
  validateSearch: chatSearch,
  beforeLoad: ({ params }) => {
    if (!UUID.test(params.channelId)) throw redirect({ to: '/w/$workspaceId/chat', params: { workspaceId: params.workspaceId } });
  },
  component: function ChatChannelRoute() {
    const { workspaceId, channelId } = chatChannelRoute.useParams();
    const { thread } = chatChannelRoute.useSearch();
    return <ChatPage workspaceId={workspaceId} channelId={channelId} threadId={thread} />;
  },
});

const chatMessageRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/chat/m/$messageId',
  beforeLoad: ({ params }) => {
    if (!UUID.test(params.messageId)) throw redirect({ to: '/w/$workspaceId/chat', params: { workspaceId: params.workspaceId } });
  },
  component: function ChatMessageRoute() {
    const { workspaceId, messageId } = chatMessageRoute.useParams();
    return <ChatMessageRedirect workspaceId={workspaceId} messageId={messageId} />;
  },
});

/** A simple page under /w/$workspaceId that only needs the workspace id. */
function workspacePage<TPath extends string>(path: TPath, Page: (props: { workspaceId: string }) => React.ReactNode) {
  return createRoute({
    getParentRoute: () => workspaceRoute,
    path,
    component: function WorkspacePageRoute() {
      return <Page workspaceId={workspaceRoute.useParams().workspaceId} />;
    },
  });
}

const directoryRoute = workspacePage('/people', DirectoryPage);
const departmentsRoute = workspacePage('/people/departments', DepartmentsPage);
const timeOffRoute = workspacePage('/people/time-off', TimeOffPage);
const attendanceRoute = workspacePage('/people/attendance', AttendancePage);
const approvalsRoute = workspacePage('/people/approvals', ApprovalsPage);
const leaveTypesRoute = workspacePage('/people/leave-types', LeaveTypesPage);
const auditLogRoute = workspacePage('/audit-log', WorkspaceAuditLogPage);
const inboxRoute = workspacePage('/inbox', InboxPage);
const businessCalendarRoute = workspacePage('/business-calendar', BusinessCalendarPage);
const atlasRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/architecture-atlas',
  validateSearch: (query: Record<string, unknown>): { system?: string; service?: string } => ({
    system: typeof query.system === 'string' && UUID.test(query.system) ? query.system : undefined,
    service: typeof query.service === 'string' && UUID.test(query.service) ? query.service : undefined,
  }),
  component: function AtlasRoute() {
    const { workspaceId } = atlasRoute.useParams();
    return <ArchitectureAtlasPage workspaceId={workspaceId} />;
  },
});
const companyBrainRoute = workspacePage('/company-brain', CompanyBrainPage);
const pullQueueRoute = workspacePage('/pull-requests', PullQueuePage);
const environmentMapRoute = workspacePage('/environments', EnvironmentMapPage);
const bugTriageRoute = workspacePage('/bug-triage', BugTriagePage);
const myTasksRoute = workspacePage('/my-tasks', MyTasksPage);
const dailyLogRoute = workspacePage('/daily-log', DailyLogPage);
const timesheetsRoute = workspacePage('/timesheets', TimesheetsPage);

const membersRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/members',
  component: function MembersRoute() {
    return <MembersPage workspaceId={workspaceRoute.useParams().workspaceId} />;
  },
});

const rolesRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/roles',
  component: function RolesRoute() {
    return <RolesPage workspaceId={workspaceRoute.useParams().workspaceId} />;
  },
});

/** E3: what someone can do and why; opened from an access request with that request filled in. */
const accessRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/access',
  validateSearch: (search: Record<string, unknown>): { user?: string; permission?: string; space?: string } => ({
    user: typeof search.user === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(search.user) ? search.user : undefined,
    permission: typeof search.permission === 'string' && /^[a-z]+\.[a-z_]+$/.test(search.permission) ? search.permission : undefined,
    space: typeof search.space === 'string' && UUID.test(search.space) ? search.space : undefined,
  }),
  component: function AccessRoute() {
    const { user, permission, space } = accessRoute.useSearch();
    return <AccessPage workspaceId={workspaceRoute.useParams().workspaceId} initial={{ userId: user, permission, spaceId: space }} />;
  },
});

/** Personal appearance settings; shown inside the workspace shell, saved per user (not per workspace). */
const appearanceRoute = createRoute({ getParentRoute: () => workspaceRoute, path: '/appearance', component: AppearancePage });
const securityRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/security',
  component: function SecurityRoute() {
    return (
      <SecurityPage>
        <ExtensionConnectionsCard workspaceId={workspaceRoute.useParams().workspaceId} />
        <AiAssistantsCard workspaceId={workspaceRoute.useParams().workspaceId} />
      </SecurityPage>
    );
  },
});

const organizationsRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/organizations',
  component: function OrganizationsRoute() {
    return <OrganizationsPage workspaceId={workspaceRoute.useParams().workspaceId} />;
  },
});

const organizationRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/organizations/$organizationId',
  component: function OrganizationRoute() {
    const { workspaceId, organizationId } = organizationRoute.useParams();
    return <OrganizationPage key={organizationId} workspaceId={workspaceId} organizationId={organizationId} />;
  },
});

const settingsRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/settings',
  component: function SettingsRoute() {
    return <WorkspaceSettingsPage workspaceId={workspaceRoute.useParams().workspaceId} />;
  },
});

const routeTree = rootRoute.addChildren([
  feedbackPortalRoute,
  trackingRoute,
  sharedBugRoute,
  invitationRoute,
  setupRoute,
  publicLayout.addChildren([signInRoute, signUpRoute, forgotPasswordRoute, resetPasswordRoute, twoFactorRoute]),
  appLayout.addChildren([
    indexRoute,
    onboardingRoute,
    organizationHomeRoute,
    connectExtensionRoute,
    adminRoute.addChildren([adminIndexRoute, adminOrganizationsRoute, adminUsersRoute, adminWorkspacesRoute, adminAuditRoute, adminSettingsRoute, adminSecurityRoute]),
    workspaceRoute.addChildren([
      workspaceHomeRoute,
      inboxRoute,
      taskLinkRoute,
      listRoute,
      projectRoute,
      projectIndexRoute,
      businessCalendarRoute,
      atlasRoute,
      companyBrainRoute,
      pullQueueRoute, environmentMapRoute, bugTriageRoute,
      myTasksRoute,
      dailyLogRoute,
      timesheetsRoute,
      sprintsRoute,
      sprintBoardRoute,
      meetingRoute,
      documentsRoute,
      documentRoute,
      chatRoute,
      officeRoute,
      chatChannelRoute,
      chatMessageRoute,
      directoryRoute,
      departmentsRoute,
      timeOffRoute,
      attendanceRoute,
      approvalsRoute,
      leaveTypesRoute,
      auditLogRoute,
      membersRoute,
      rolesRoute,
      accessRoute,
      settingsRoute,
      appearanceRoute,
      securityRoute,
      organizationsRoute,
      organizationRoute,
    ]),
  ]),
]);

export function createAppRouter(queryClient: QueryClient) {
  return createRouter({ routeTree, context: { queryClient }, defaultPreload: 'intent', scrollRestoration: true });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
