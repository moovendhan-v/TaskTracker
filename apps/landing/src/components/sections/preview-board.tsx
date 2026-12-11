const columns = [
  {
    name: 'To do',
    dot: 'bg-status-todo',
    cards: [
      { title: 'Google SSO fails on iPad', tag: 'Bug', priority: 'bg-priority-high', who: 'LM' },
      { title: 'Search: typo tolerance', tag: 'Feature', priority: 'bg-priority-normal', who: 'AT' },
    ],
  },
  {
    name: 'In progress',
    dot: 'bg-status-in-progress',
    cards: [
      { title: 'Apple Pay and Google Pay checkout', tag: 'Feature', priority: 'bg-priority-urgent', who: 'PR' },
      { title: 'Push notifications for orders', tag: 'Feature', priority: 'bg-priority-high', who: 'DO' },
    ],
  },
  {
    name: 'Done',
    dot: 'bg-status-done',
    cards: [{ title: 'Write the first user stories', tag: 'Task', priority: 'bg-priority-low', who: 'SL' }],
  },
];

/** Burndown for a 10-day sprint: ideal line and actual remaining points. */
const actual = [38, 36, 35, 31, 30, 27, 25];
const toPoints = (values: number[]) => values.map((v, i) => `${(i / 9) * 100},${100 - (v / 38) * 100}`).join(' ');

export function PreviewBoard() {
  return (
    <div className="mt-4 hidden gap-3 sm:grid lg:grid-cols-[1fr_15rem]">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {columns.map((column) => (
          <div key={column.name} className="rounded-xl bg-muted/70 p-2">
            <p className="flex items-center gap-2 px-1 pb-2 text-xs font-medium">
              <span className={`size-2 rounded-full ${column.dot}`} /> {column.name}
              <span className="text-muted-foreground">{column.cards.length}</span>
            </p>
            <div className="grid gap-2">
              {column.cards.map((card) => (
                <div key={card.title} className="rounded-lg border bg-card p-2.5 shadow-sm">
                  <p className="text-xs leading-snug font-medium">{card.title}</p>
                  <div className="mt-2 flex items-center gap-2">
                    <span className={`size-2 rounded-full ${card.priority}`} />
                    <span className="rounded bg-muted px-1.5 text-[10px] text-muted-foreground">{card.tag}</span>
                    <span className="ml-auto grid size-5 place-items-center rounded-full bg-primary-soft text-[9px] font-semibold text-primary">{card.who}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="rounded-xl border bg-card p-3">
        <p className="text-xs font-medium">Sprint 14 burndown</p>
        <p className="text-[11px] text-muted-foreground">25 of 38 points left · 3 days to go</p>
        <svg viewBox="-2 -4 104 108" className="mt-3 h-28 w-full overflow-visible" preserveAspectRatio="none">
          {[0, 25, 50, 75, 100].map((y) => (
            <line key={y} x1="0" x2="100" y1={y} y2={y} className="stroke-chart-grid" strokeWidth="0.6" vectorEffect="non-scaling-stroke" />
          ))}
          <line x1="0" y1="0" x2="100" y2="100" className="stroke-chart-other" strokeDasharray="4 3" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
          <polyline points={toPoints(actual)} fill="none" className="stroke-primary" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
        <div className="mt-2 flex gap-3 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1">
            <span className="h-0.5 w-3 bg-primary" /> Remaining
          </span>
          <span className="flex items-center gap-1">
            <span className="h-0.5 w-3 bg-chart-other" /> Ideal
          </span>
        </div>
      </div>
    </div>
  );
}
