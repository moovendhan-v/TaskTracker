// Global command palette (⌘K): search tasks, docs, channels and people from anywhere, and jump to
// any area. Each source is searched with the signed-in person's own access, so results never leak
// past what the server allows. The palette opens on Cmd/Ctrl+K from any workspace page.
export const id = '04-command-palette';
export const title = 'Jump anywhere (⌘K)';

export const steps = [
  { goto: '/' },
  { caption: 'Press ⌘K to jump anywhere', hold: 1600 },

  // The listener is on window, so the key combo works wherever the cursor is.
  { press: 'Control+k' },
  { wait: 700 },

  // Type a query; results stream in grouped by Tasks / Docs / Channels / People. optional() so an
  // empty instance (nothing matches) still records cleanly.
  { type: { label: 'Search or jump to' }, text: 'launch', delay: 80, optional: true },
  { wait: 1500 },
  { caption: 'One search across tasks, docs, channels and people', hold: 1900 },

  { press: 'Escape' },
  { caption: '' },
  { wait: 400 },
];
