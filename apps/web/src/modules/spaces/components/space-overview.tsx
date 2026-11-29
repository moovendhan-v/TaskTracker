import { Link } from '@tanstack/react-router';
import {
  BugIcon,
  ClipboardCheckIcon,
  ClockIcon,
  LayoutDashboardIcon,
  ListChecksIcon,
  RocketIcon,
  ZapIcon,
  type LucideIcon,
} from 'lucide-react';
import type { SpaceSidebarCountsResponse } from '@taskflow/shared-types';
import { cn } from '@/lib/cn';

type Tone = 'neutral' | 'danger' | 'warning' | 'primary' | 'good';

const TONE: Record<Tone, string> = {
  neutral: 'bg-sidebar-border/70 text-sidebar-foreground/80',
  danger: 'bg-critical/20 text-critical',
  warning: 'bg-warning/20 text-warning',
  primary: 'bg-primary/20 text-primary',
  good: 'bg-good/20 text-good',
};

/**
 * A count that pops when it changes: re-keyed on its value, so a live update (over the
 * WebSocket) replays the entrance. Hidden at zero unless `showZero`.
 */
export function LiveCount({
  value,
  tone = 'neutral',
  label,
  word,
  showZero = false,
  className,
}: {
  value: number;
  tone?: Tone;
  label: string;
  /** A short word shown after the number (e.g. "due"), when the count alone would be ambiguous. */
  word?: string;
  showZero?: boolean;
  className?: string;
}) {
  if (!value && !showZero) return null;
  return (
    <span
      key={value}
      aria-label={`${value} ${label}`}
      title={`${value} ${label}`}
      className={cn('inline-flex min-w-5 animate-in items-center justify-center rounded-full px-1.5 text-[11px] font-semibold leading-5 tabular-nums zoom-in-75 fade-in-0 duration-300', TONE[tone], className)}
    >
      {value > 999 ? '999+' : value}
      {word ? <span className="ml-0.5 font-medium">{word}</span> : null}
    </span>
  );
}

/** A pulsing dot on a collapsed project when something needs attention (overdue work, urgent bugs). */
export function AttentionDot({ counts }: { counts: SpaceSidebarCountsResponse | undefined }) {
  if (!counts || (counts.overdueTasks === 0 && counts.urgentBugs === 0)) return null;
  const why = [counts.overdueTasks ? `${counts.overdueTasks} overdue` : '', counts.urgentBugs ? `${counts.urgentBugs} urgent bugs` : ''].filter(Boolean).join(', ');
  return (
    <span className="relative flex size-2 shrink-0" title={why} aria-label={why} role="img">
      <span className="absolute inline-flex size-full animate-ping rounded-full bg-critical opacity-60" />
      <span className="relative inline-flex size-2 rounded-full bg-critical" />
    </span>
  );
}

interface SectionProps {
  workspaceId: string;
  spaceId: string;
  view: string;
  icon: LucideIcon;
  /** Tailwind classes for the icon tile, e.g. "bg-critical/15 text-critical". */
  tint: string;
  label: string;
  children?: React.ReactNode;
  search?: Record<string, string>;
}

/** One of a project's sections: a tinted icon tile, its name and its live count. */
function SectionLink({ workspaceId, spaceId, view, icon: Icon, tint, label, children, search }: SectionProps) {
  return (
    <Link
      to="/w/$workspaceId/p/$spaceId/$view"
      params={{ workspaceId, spaceId, view }}
      search={search ?? {}}
      className="group/section flex items-center gap-2 rounded-md px-1.5 py-1 text-[13px] text-sidebar-foreground/85 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"
      activeProps={{ className: 'bg-sidebar-accent font-medium text-sidebar-foreground' }}
      activeOptions={{ exact: false, includeSearch: false }}
    >
      <span className={cn('flex size-5 shrink-0 items-center justify-center rounded-md transition-transform group-hover/section:scale-110', tint)}>
        <Icon className="size-3.5" />
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {children}
    </Link>
  );
}

const daysUntil = (day: string) => Math.ceil((Date.parse(`${day}T23:59:59`) - Date.now()) / 86_400_000);

/**
 * Under an open project: a one-line pulse (open, overdue, yours), the running sprint with its
 * progress, and every section of the project with its live count.
 */
export function SpaceOverview({ workspaceId, spaceId, tasksView, counts }: { workspaceId: string; spaceId: string; tasksView: string; counts: SpaceSidebarCountsResponse | undefined }) {
  const c = counts;
  const sprintLeft = c?.activeSprintEndDate ? daysUntil(c.activeSprintEndDate) : null;
  const sprintPercent = c && c.activeSprintTotal ? Math.round((c.activeSprintDone / c.activeSprintTotal) * 100) : 0;

  return (
    <div className="grid gap-1 pb-1">
      {c && (c.overdueTasks || c.myOpenTasks) ? (
        <div className="flex flex-wrap items-center gap-1.5 px-1.5 pt-0.5 text-[11px] text-sidebar-muted" aria-label="Needs you">
          {c.overdueTasks ? (
            <span className="tabular-nums text-critical">
              <span key={c.overdueTasks} className="inline-block animate-in font-semibold fade-in-0 zoom-in-75 duration-300">
                {c.overdueTasks}
              </span>{' '}
              overdue
            </span>
          ) : null}
          {c.overdueTasks && c.myOpenTasks ? <span aria-hidden>·</span> : null}
          {c.myOpenTasks ? (
            <span className="tabular-nums">
              <span key={c.myOpenTasks} className="inline-block animate-in font-semibold text-primary fade-in-0 zoom-in-75 duration-300">
                {c.myOpenTasks}
              </span>{' '}
              assigned to you
            </span>
          ) : null}
        </div>
      ) : null}

      {c?.activeSprintName ? (
        <Link
          to="/w/$workspaceId/p/$spaceId/$view"
          params={{ workspaceId, spaceId, view: 'sprints' }}
          className="mx-0.5 grid gap-1 rounded-lg border border-sidebar-border bg-sidebar-accent/40 px-2 py-1.5 transition-colors hover:border-chart-1/50 hover:bg-sidebar-accent"
          aria-label={`Sprint ${c.activeSprintName}: ${c.activeSprintDone} of ${c.activeSprintTotal} done${sprintLeft !== null ? `, ${sprintLeft} days left` : ''}`}
        >
          <span className="flex items-center gap-1.5 text-xs">
            <RocketIcon className="size-3.5 shrink-0 text-chart-1" />
            <span className="min-w-0 flex-1 truncate font-medium text-sidebar-foreground">{c.activeSprintName}</span>
            {sprintLeft !== null ? (
              <span className={cn('shrink-0 text-[11px] tabular-nums', sprintLeft <= 1 ? 'text-critical' : sprintLeft <= 3 ? 'text-warning' : 'text-sidebar-muted')}>
                {sprintLeft < 0 ? 'ended' : sprintLeft === 0 ? 'ends today' : `${sprintLeft}d left`}
              </span>
            ) : null}
          </span>
          <span className="flex items-center gap-2">
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-sidebar-border">
              <span className="block h-full rounded-full bg-chart-1 transition-[width] duration-700 ease-out" style={{ width: `${sprintPercent}%` }} />
            </span>
            <span className="text-[10px] text-sidebar-muted tabular-nums">
              {c.activeSprintDone}/{c.activeSprintTotal}
            </span>
          </span>
        </Link>
      ) : null}

      <nav aria-label="Project sections" className="grid gap-px">
        <SectionLink workspaceId={workspaceId} spaceId={spaceId} view={tasksView} icon={ListChecksIcon} tint="bg-chart-1/15 text-chart-1" label="Tasks">
          {c?.dueSoonTasks ? <LiveCount value={c.dueSoonTasks} tone="warning" label="due this week" word="due" /> : null}
          <LiveCount value={c?.openTasks ?? 0} label="open tasks" />
        </SectionLink>
        <SectionLink workspaceId={workspaceId} spaceId={spaceId} view="bugs" icon={BugIcon} tint="bg-critical/15 text-critical" label="Bugs">
          {c?.urgentBugs ? <LiveCount value={c.urgentBugs} tone="danger" label="urgent bugs (P0/P1)" word="urgent" /> : null}
          <LiveCount value={c?.openBugs ?? 0} label="open bugs" />
        </SectionLink>
        <SectionLink workspaceId={workspaceId} spaceId={spaceId} view="sprints" icon={RocketIcon} tint="bg-chart-1/15 text-chart-1" label="Sprints">
          {c?.activeSprintName ? <span className="size-1.5 shrink-0 rounded-full bg-good" title="A sprint is running" aria-label="A sprint is running" role="img" /> : null}
        </SectionLink>
        <SectionLink workspaceId={workspaceId} spaceId={spaceId} view="qa" icon={ClipboardCheckIcon} tint="bg-good/15 text-good" label="QA">
          <LiveCount value={c?.openQaPlans ?? 0} tone="good" label="open test plans" />
        </SectionLink>
        <SectionLink workspaceId={workspaceId} spaceId={spaceId} view="automations" icon={ZapIcon} tint="bg-warning/15 text-warning" label="Automations">
          <LiveCount value={c?.enabledAutomations ?? 0} label="automations on" />
        </SectionLink>
        <SectionLink workspaceId={workspaceId} spaceId={spaceId} view="dashboard" icon={LayoutDashboardIcon} tint="bg-primary/15 text-primary" label="Dashboard" />
        <SectionLink workspaceId={workspaceId} spaceId={spaceId} view="time" icon={ClockIcon} tint="bg-warning/15 text-warning" label="Time" />
      </nav>
    </div>
  );
}
