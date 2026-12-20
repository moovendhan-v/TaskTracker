// Business calendar: schedule and see events against task deadlines, so prerequisite dates are
// visible in one place. It reuses the documents permissions (doc.view to see, doc.create to add),
// so it needs no new backend surface.
export const id = '08-business-calendar';
export const title = 'Plan on the business calendar';

export const steps = [
  { goto: '/' },
  { caption: 'See deadlines on the business calendar', hold: 1600 },

  { click: { role: 'link', name: 'Business calendar' }, optional: true },
  { wait: 1100 },
  { caption: 'Events and task deadlines, together', hold: 2000 },

  { caption: '' },
  { wait: 400 },
];
