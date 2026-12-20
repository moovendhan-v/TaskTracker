// Department-based access control: grant a workspace role to a department (an HR team) and every
// member inherits it on top of their own role — "the Engineering team may do X" instead of setting
// it person by person. Granting is gated to roles.manage, uses the anti-escalation rule, writes an
// audit entry, and is never offered to AI agents.
export const id = '07-department-access';
export const title = 'Give a team its access';

export const steps = [
  { goto: '/' },
  { caption: 'Grant access to a whole team', hold: 1600 },

  { click: { role: 'link', name: 'Departments' }, optional: true },
  { wait: 900 },

  // "Manage roles for <department>" — name match is a substring, so it finds the first one. Shows
  // only with roles.manage; optional() keeps the render clean otherwise.
  { click: { role: 'button', name: 'Manage roles' }, optional: true },
  { wait: 1100 },
  { caption: 'Everyone in the team inherits the role', hold: 2000 },

  { press: 'Escape' },
  { caption: '' },
  { wait: 400 },
];
