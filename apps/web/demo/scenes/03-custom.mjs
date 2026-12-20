// CUSTOMIZE ME — the easy way. This whole scene is just a list of steps (no Playwright code).
// Reorder, add, or remove lines to build your own demo. See demo/lib/steps.mjs for every step and
// target form. Add `optional: true` to a step so it's skipped (not fatal) if it doesn't apply yet.
export const id = '03-custom';
export const title = 'Custom (declarative)';

export const steps = [
  { goto: '/' },
  { caption: 'Your TaskFlow workspace', hold: 1800 },

  { hover: { role: 'link', name: 'People' }, optional: true },
  { wait: 600 },

  { caption: 'Add a task', hold: 1200 },
  { click: { role: 'button', name: 'Add task' }, optional: true },
  { type: { label: 'New task name' }, text: 'Ship the launch', optional: true },
  { press: 'Enter', optional: true },
  { wait: 900 },

  { caption: '' },
];
