// Natural-language quick add: the inline "Add task" row understands shorthand as you type —
// `!high` (priority), `#bug` (type) and `@tomorrow` (due date) — and shows a live preview of what it
// parsed. The server still validates every field. See parseQuickTask in @taskflow/shared-types.
export const id = '05-quick-add';
export const title = 'Natural-language quick add';

export const steps = [
  { goto: '/' },
  { caption: 'Add a task in plain language', hold: 1600 },

  // Quick add lives on list and board views. Open "My tasks" (or any list) to reach the add row.
  { click: { role: 'link', name: 'My tasks' }, optional: true },
  { wait: 700 },

  { click: { role: 'button', name: 'Add task' }, optional: true },
  { type: { label: 'New task name' }, text: 'Fix login crash !high #bug @tomorrow', delay: 60, optional: true },
  { wait: 1700 }, // let the live preview chips (priority / type / due) appear
  { caption: 'Priority, type and due date — parsed as you type', hold: 2000 },

  { press: 'Enter', optional: true }, // creates it through the normal, server-validated mutation
  { wait: 900 },
  { caption: '' },
  { wait: 400 },
];
