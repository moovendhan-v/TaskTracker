import { CalendarClock, CircleAlert, Clock3, FolderKanban, Home, Inbox, ListTodo, MessagesSquare, FileText, Timer } from 'lucide-react';
import { Logo } from '@/components/common/logo';
import { Card } from '@/components/ui/card';
import { PreviewBoard } from './preview-board';

const stats = [
  { label: 'Projects', value: '3', icon: FolderKanban },
  { label: 'Open tasks', value: '34', icon: ListTodo, note: '5 closed this week' },
  { label: 'Overdue', value: '1', icon: CircleAlert, tone: 'text-critical' },
  { label: 'Due in 7 days', value: '6', icon: CalendarClock, tone: 'text-warning' },
  { label: 'Hours logged', value: '32.5 h', icon: Clock3, note: 'this week' },
];

const nav = [
  { label: 'Home', icon: Home, active: true },
  { label: 'Inbox', icon: Inbox, count: 2 },
  { label: 'Chat', icon: MessagesSquare },
  { label: 'Docs', icon: FileText },
  { label: 'Timesheets', icon: Timer },
];

/** A static, non-interactive picture of the TaskFlow Home dashboard, drawn with the app's own tokens. */
export function DashboardPreview() {
  return (
    <div className="relative mx-auto mt-14 max-w-5xl" role="img" aria-label="Preview of the TaskFlow Home dashboard: project stats, a sprint board and a burndown chart">
      <div className="absolute -inset-x-10 -inset-y-6 -z-10 rounded-[2.5rem] bg-gradient-to-br from-accent-violet/30 via-transparent to-accent-cyan/25 blur-3xl" aria-hidden />
      <Card className="gradient-ring glow-violet overflow-hidden rounded-2xl" aria-hidden>
        <div className="flex h-10 items-center gap-2 border-b bg-muted/60 px-4">
          <span className="size-3 rounded-full bg-border-strong" />
          <span className="size-3 rounded-full bg-border-strong" />
          <span className="size-3 rounded-full bg-border-strong" />
          <span className="mx-auto rounded-md bg-background px-3 py-0.5 font-mono text-xs text-muted-foreground">taskflow.cybertechmind.com</span>
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="size-2 rounded-full bg-good" /> Live
          </span>
        </div>
        <div className="flex text-left">
          <aside className="hidden w-48 shrink-0 border-r bg-sidebar p-3 md:block">
            <Logo className="mb-4 px-2 text-sm" />
            <ul className="grid gap-0.5 text-sm">
              {nav.map(({ label, icon: Icon, active, count }) => (
                <li key={label} className={`flex items-center gap-2 rounded-md px-2 py-1.5 ${active ? 'bg-sidebar-accent font-medium' : 'text-sidebar-muted'}`}>
                  <Icon className="size-4" /> {label}
                  {count ? <span className="ml-auto rounded-full bg-highlight px-1.5 text-[10px] font-semibold text-white">{count}</span> : null}
                </li>
              ))}
            </ul>
            <p className="mt-5 px-2 text-[10px] font-semibold tracking-wider text-sidebar-muted uppercase">Spaces</p>
            <ul className="mt-1 grid gap-0.5 text-sm">
              {[
                ['Scrum team', 'bg-chart-1'],
                ['Website relaunch', 'bg-chart-3'],
                ['Q1 launch campaign', 'bg-chart-2'],
              ].map(([name, color]) => (
                <li key={name} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sidebar-muted">
                  <span className={`size-3 rounded ${color}`} /> {name}
                </li>
              ))}
            </ul>
          </aside>
          <div className="min-w-0 flex-1 p-4 sm:p-6">
            <p className="text-lg font-semibold">Good morning, Priya</p>
            <p className="text-sm text-muted-foreground">Everything across your projects</p>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {stats.map(({ label, value, icon: Icon, note, tone }) => (
                <div key={label} className="rounded-xl border bg-card p-3">
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Icon className="size-3.5" /> {label}
                  </p>
                  <p className={`mt-1 text-2xl font-semibold ${tone ?? ''}`}>{value}</p>
                  {note ? <p className="text-[11px] text-muted-foreground">{note}</p> : null}
                </div>
              ))}
            </div>
            <PreviewBoard />
          </div>
        </div>
      </Card>
    </div>
  );
}
