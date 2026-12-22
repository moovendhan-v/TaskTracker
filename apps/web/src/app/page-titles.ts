/**
 * The browser tab title of every page, by route path. A page that names a specific thing (a task,
 * a doc, a channel) refines its own title; this is the title until it does, and for every other page.
 */
const TITLES: Record<string, string> = {
  '/': 'Home',
  '/setup': 'Set up',
  '/sign-in': 'Sign in',
  '/sign-up': 'Create your account',
  '/forgot-password': 'Forgot password',
  '/reset-password': 'Reset password',
  '/two-factor': 'Two-step sign-in',
  '/onboarding': 'Get started',
  '/invite/$token': 'Invitation',
  '/f/$key': 'Report a problem',
  '/f/track/$token': 'Your report',
  '/s/$token': 'Shared',
  '/extension/connect': 'Connect the browser extension',
  '/o/$organizationId': 'Organization',
  '/admin': 'Admin',
  '/admin/organizations': 'Organizations · Admin',
  '/admin/users': 'Users · Admin',
  '/admin/workspaces': 'Workspaces · Admin',
  '/admin/audit-log': 'Audit log · Admin',
  '/admin/settings': 'Settings · Admin',
  '/admin/security': 'Security · Admin',
  '/w/$workspaceId': 'Home',
  '/w/$workspaceId/inbox': 'Inbox',
  '/w/$workspaceId/t/$taskId': 'Task',
  '/w/$workspaceId/l/$listId': 'List',
  '/w/$workspaceId/p/$spaceId': 'Project',
  '/w/$workspaceId/p/$spaceId/$view': 'Project',
  '/w/$workspaceId/p/$spaceId/meeting-minutes': 'Meeting minutes',
  '/w/$workspaceId/business-calendar': 'Business calendar',
  '/w/$workspaceId/architecture-atlas': 'Architecture atlas',
  '/w/$workspaceId/company-brain': 'Company brain',
  '/w/$workspaceId/pull-requests': 'Pull requests',
  '/w/$workspaceId/environments': 'Environments',
  '/w/$workspaceId/bug-triage': 'Bug triage',
  '/w/$workspaceId/my-tasks': 'My tasks',
  '/w/$workspaceId/daily-log': 'Daily log',
  '/w/$workspaceId/timesheets': 'Timesheets',
  '/w/$workspaceId/s/$spaceId/sprints': 'Sprints',
  '/w/$workspaceId/sprints/$sprintId': 'Sprint',
  '/w/$workspaceId/docs': 'Docs',
  '/w/$workspaceId/docs/$documentId': 'Doc',
  '/w/$workspaceId/chat': 'Chat',
  '/w/$workspaceId/chat/$channelId': 'Chat',
  '/w/$workspaceId/chat/m/$messageId': 'Chat',
  '/w/$workspaceId/office': 'Office',
  '/w/$workspaceId/people': 'People',
  '/w/$workspaceId/people/departments': 'Departments',
  '/w/$workspaceId/people/time-off': 'Time off',
  '/w/$workspaceId/people/attendance': 'Attendance',
  '/w/$workspaceId/people/approvals': 'Approvals',
  '/w/$workspaceId/people/leave-types': 'Leave types',
  '/w/$workspaceId/audit-log': 'Audit log',
  '/w/$workspaceId/members': 'Members',
  '/w/$workspaceId/roles': 'Roles',
  '/w/$workspaceId/access': 'Access',
  '/w/$workspaceId/settings': 'Settings',
  '/w/$workspaceId/appearance': 'Appearance',
  '/w/$workspaceId/security': 'Security',
  '/w/$workspaceId/organizations': 'Organizations',
  '/w/$workspaceId/organizations/$organizationId': 'Organization',
};

export const APP_NAME = 'TaskFlow';
export const NOT_FOUND_TITLE = 'Page not found';

/** The page's own title, or undefined for a path without one. Trailing slashes don't matter. */
export function pageTitle(fullPath: string): string | undefined {
  const path = fullPath.length > 1 ? fullPath.replace(/\/+$/, '') : fullPath;
  return TITLES[path];
}

/** "My tasks · TaskFlow", or just the app name. */
export function documentTitle(title: string | undefined): string {
  return title ? `${title} · ${APP_NAME}` : APP_NAME;
}
