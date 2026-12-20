// Customizable virtual office: each workspace arranges its own floor. Admins open "Edit layout" and
// get a visual grid editor — drag a room to move it, drag a corner to resize, add/delete/rename
// rooms and pick the type (desks, focus, lounge, meeting). The floor is validated on the server and
// the change is hidden from AI agents (@AgentTool(false)).
export const id = '06-office-floor';
export const title = 'Design your office floor';

export const steps = [
  { goto: '/' },
  { caption: 'A virtual office you can lay out', hold: 1600 },

  { click: { role: 'link', name: 'Office' }, optional: true },
  { wait: 900 },

  // "Edit layout" shows only with workspace.manage; optional() so a member-only session still records.
  { click: { role: 'button', name: 'Edit layout' }, optional: true },
  { wait: 1000 },
  { caption: 'Drag rooms to move or resize — validated live', hold: 2000 },

  { press: 'Escape' }, // close the editor dialog without saving
  { caption: '' },
  { wait: 400 },
];
