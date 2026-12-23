import { FileText, MessagesSquare, ScrollText, ShieldCheck, Users, Workflow, type LucideIcon } from 'lucide-react';
import { SectionHeading } from '@/components/common/section-heading';
import { cn } from '@/lib/cn';
import { shot as screenshot, SIZES, type ShotName } from '@/lib/shots';

type Shot = { title: string; text: string; image: ShotName; alt: string; wide?: boolean };

/** Real screens from the app (dark theme, demo workspace), cropped to the work area. */
const shots: Shot[] = [
  {
    title: 'Projects, your way',
    text: 'List, board, table, calendar and timeline views of the same tasks. Move one and the whole team sees it, live.',
    image: 'app-list',
    alt: 'A project list grouped by status, with assignees, priorities and dates',
    wide: true,
  },
  {
    title: 'Sprints that add up',
    text: 'Burndown, time gone and open work per person, so on Monday you know whether Friday is realistic.',
    image: 'app-sprints',
    alt: 'An active sprint with its burndown chart and work per person',
  },
  {
    title: 'A timeline you can drag',
    text: 'Drag a bar to move a task, drag its edge to change the due date. Phases and dependencies stay in view.',
    image: 'app-timeline',
    alt: 'A project timeline with task bars across two weeks',
  },
  {
    title: 'Time and timesheets',
    text: 'Drag on a day to log hours. See where every hour went, by person, project or week.',
    image: 'app-timesheets',
    alt: 'A weekly timesheet with logged blocks of time',
    wide: true,
  },
];

const more: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: MessagesSquare, title: 'Chat next to the work', text: 'Channels, threads, mentions and files. Turn a message into a task.' },
  { icon: FileText, title: 'Docs and slides', text: 'Specs and notes live with their tasks, and any page presents as slides.' },
  { icon: Users, title: 'People and HR', text: 'Directory, time off, approvals and attendance, built in.' },
  { icon: Workflow, title: 'No-code automations', text: 'When a task is created or moved, notify, assign or move it on.' },
  { icon: ShieldCheck, title: 'Roles and access', text: 'Policies decide who can do what, and the checker explains why.' },
  { icon: ScrollText, title: 'Audit log', text: 'Every change to members, roles, settings and HR: who, what, when.' },
];

export function Features() {
  return (
    <section id="features" className="scroll-mt-20 py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeading eyebrow="Everything in one place" title="Unmatched focus. One simple app.">
          Stop stitching together a tracker, a chat app, a wiki and a spreadsheet for time off.
        </SectionHeading>

        <ul className="mt-14 grid gap-4 lg:grid-cols-3">
          {shots.map((shot) => (
            <li key={shot.title} className={cn('group flex flex-col overflow-hidden rounded-2xl border bg-zinc-950 shadow-lg shadow-black/5', shot.wide && 'lg:col-span-2')}>
              <div className={cn('relative overflow-hidden', shot.wide ? 'aspect-[16/8]' : 'aspect-[16/12] lg:aspect-auto lg:flex-1')}>
                <img
                  {...screenshot(shot.image)}
                  sizes={shot.wide ? SIZES.twoThirds : SIZES.third}
                  alt={shot.alt}
                  loading="lazy"
                  decoding="async"
                  className="absolute inset-0 h-full w-full object-cover object-left-top transition-transform duration-500 group-hover:scale-[1.02]"
                />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-zinc-950 to-transparent" aria-hidden />
              </div>
              <div className="px-6 pt-2 pb-6">
                <h3 className="font-semibold text-zinc-50">{shot.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">{shot.text}</p>
              </div>
            </li>
          ))}
        </ul>

        <ul className="mt-14 grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          {more.map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex gap-4">
              <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
                <Icon className="size-5" aria-hidden />
              </span>
              <div>
                <h3 className="font-semibold">{title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
