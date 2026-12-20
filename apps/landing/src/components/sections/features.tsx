import { Armchair, CalendarCheck, CalendarRange, Command, FileText, KanbanSquare, MessagesSquare, ScrollText, ShieldCheck, Timer, Users, Workflow, type LucideIcon } from 'lucide-react';
import { SectionHeading } from '@/components/common/section-heading';

const features: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: KanbanSquare, title: 'Projects, your way', text: 'List, board, table, calendar and timeline views of the same tasks. Add one in plain language — “Fix login !high #bug @tomorrow” — and blockers keep work in the right order.' },
  { icon: CalendarRange, title: 'Sprints that add up', text: 'Story points, burndown and workload per person, so you know on Monday whether Friday is realistic.' },
  { icon: Timer, title: 'Time and timesheets', text: 'Log time on any task and see where every hour went, by person, project or week.' },
  { icon: MessagesSquare, title: 'Chat next to the work', text: 'Channels, threads, mentions and files. Turn any message into a task without leaving the conversation.' },
  { icon: FileText, title: 'Docs inside projects', text: 'Specs, notes and checklists live with the tasks they describe, with live cursors when you edit together.' },
  { icon: Users, title: 'People and HR', text: 'Directory, time off, approvals and attendance built in, so the plan matches who is actually around.' },
  { icon: Workflow, title: 'No-code automations', text: 'When a task is created or moved, notify people, assign it or move it on. No scripts to maintain.' },
  { icon: ShieldCheck, title: 'Roles and access', text: 'Roles and policies decide who can do what — grant a whole team its access at once, and the access checker explains exactly why someone can or cannot.' },
  { icon: ScrollText, title: 'Audit log', text: 'Every change to members, roles, settings and HR records is recorded: who, what and when.' },
  { icon: Command, title: 'Jump anywhere (⌘K)', text: 'One command palette searches tasks, docs, channels and people — each with your own access — and takes you there in a keystroke.' },
  { icon: Armchair, title: 'A virtual office', text: 'See who’s around on a floor you lay out yourself — drag rooms to move or resize them — and drop into a meeting room’s huddle.' },
  { icon: CalendarCheck, title: 'Business calendar', text: 'Plan events against task deadlines in one place, so prerequisite dates never sneak up on the team.' },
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
            <li
              key={title}
              className="group relative rounded-2xl border border-border/70 bg-card/50 p-6 backdrop-blur transition-all duration-200 hover:-translate-y-1 hover:border-accent-violet/40 hover:shadow-2xl hover:shadow-accent-violet/10"
            >
              <span className="grid size-11 place-items-center rounded-xl bg-gradient-to-br from-accent-violet to-accent-cyan text-white shadow-lg shadow-accent-violet/25">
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
