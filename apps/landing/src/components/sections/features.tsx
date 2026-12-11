import { CalendarRange, FileText, KanbanSquare, MessagesSquare, ScrollText, ShieldCheck, Timer, Users, Workflow, type LucideIcon } from 'lucide-react';
import { SectionHeading } from '@/components/common/section-heading';

const features: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: KanbanSquare, title: 'Projects, your way', text: 'List, board, table, calendar and timeline views of the same tasks. Drag a card and the whole team sees it move, live.' },
  { icon: CalendarRange, title: 'Sprints that add up', text: 'Story points, burndown and workload per person, so you know on Monday whether Friday is realistic.' },
  { icon: Timer, title: 'Time and timesheets', text: 'Log time on any task and see where every hour went, by person, project or week.' },
  { icon: MessagesSquare, title: 'Chat next to the work', text: 'Channels, threads, mentions and files. Turn any message into a task without leaving the conversation.' },
  { icon: FileText, title: 'Docs inside projects', text: 'Specs, notes and checklists live with the tasks they describe, with live cursors when you edit together.' },
  { icon: Users, title: 'People and HR', text: 'Directory, time off, approvals and attendance built in, so the plan matches who is actually around.' },
  { icon: Workflow, title: 'No-code automations', text: 'When a task is created or moved, notify people, assign it or move it on. No scripts to maintain.' },
  { icon: ShieldCheck, title: 'Roles and access', text: 'Roles and policies decide who can do what. The access checker explains exactly why someone can or cannot.' },
  { icon: ScrollText, title: 'Audit log', text: 'Every change to members, roles, settings and HR records is recorded: who, what and when.' },
];

export function Features() {
  return (
    <section id="features" className="scroll-mt-20 border-t bg-muted/30 py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeading eyebrow="Everything in one place" title="Everything your team needs. One simple app.">
          Stop stitching together a tracker, a chat app, a wiki and a spreadsheet for time off.
        </SectionHeading>
        <ul className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {features.map(({ icon: Icon, title, text }) => (
            <li key={title} className="rounded-xl border bg-card p-6 shadow-sm transition-shadow hover:shadow-md">
              <span className="grid size-10 place-items-center rounded-lg bg-primary-soft text-primary">
                <Icon className="size-5" aria-hidden />
              </span>
              <h3 className="mt-4 font-semibold">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{text}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
