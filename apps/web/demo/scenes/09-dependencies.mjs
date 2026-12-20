// Blocker dependencies: the "blocks" relation between tasks is enforced. A task can't move to a
// Done status while something that blocks it is unfinished, adding a link that would close a loop is
// refused, and every task carries a server-computed isBlocked flag shown as a red "Blocked" badge on
// boards and lists. This scene surfaces the badge where one exists.
export const id = '09-dependencies';
export const title = 'Dependencies that mean something';

export const steps = [
  { goto: '/' },
  { caption: 'Blockers keep work in the right order', hold: 1600 },

  { click: { role: 'link', name: 'My tasks' }, optional: true },
  { wait: 900 },

  // A red "Blocked" badge appears on any task an unfinished task blocks. optional() because a given
  // instance may have none — edit this scene to point at a known blocked task for a scripted demo.
  { hover: { text: 'Blocked' }, optional: true },
  { wait: 1200 },
  { caption: 'Blocked tasks can’t be marked done early', hold: 2000 },

  { caption: '' },
  { wait: 400 },
];
