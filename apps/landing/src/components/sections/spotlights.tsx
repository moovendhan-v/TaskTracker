import { BellRing, Bug, LifeBuoy, type LucideIcon } from 'lucide-react';
import { SectionHeading } from '@/components/common/section-heading';
import { cn } from '@/lib/cn';
import { shot, SIZES, type ShotName } from '@/lib/shots';

type Spotlight = { icon: LucideIcon; eyebrow: string; title: string; text: string; points: string[]; image: ShotName; alt: string };

const spotlights: Spotlight[] = [
  {
    icon: LifeBuoy,
    eyebrow: 'Website widget',
    title: 'Customers report problems from your own site',
    text: 'Add one script tag. When checkout breaks, customers tell you right there, and the report arrives in TaskFlow as a task.',
    points: ['Their summary, details and email', 'Console errors and failed requests attached', 'CAPTCHA and rate limits keep spam out'],
    image: 'widget',
    alt: 'A store checkout page with the TaskFlow report form open',
  },
  {
    icon: Bug,
    eyebrow: 'Browser extension',
    title: 'Record a bug, stop, and it is filed',
    text: 'Testers press record, reproduce the problem and press stop. The extension files a bug with everything a developer needs.',
    points: ['Screen recording and session replay', 'Console, network and clicks, with secrets removed', 'Severity, project and environment in one form'],
    image: 'extension',
    alt: 'An admin page with the TaskFlow extension panel recording a bug',
  },
  {
    icon: BellRing,
    eyebrow: 'Live notifications',
    title: 'Know the moment it happens',
    text: 'Automations and mentions notify the right people instantly, with a link straight to the task, the report or the thread.',
    points: ['Live toasts and an inbox with filters and snooze', 'Rules like “tell me about every new report”', 'Bug list with video, console and network'],
    image: 'bug',
    alt: 'A filed bug in TaskFlow with its session replay',
  },
];

export function Spotlights() {
  return (
    <section id="bug-reports" className="dark relative isolate scroll-mt-20 overflow-hidden bg-background py-20 text-foreground sm:py-28">
      <div className="beam pointer-events-none absolute inset-0 -z-10 opacity-70" aria-hidden />
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeading eyebrow="From problem to fix" title="Bug reports that arrive ready to fix">
          Reports from customers and testers land in the right project with the evidence attached, so nobody has to ask “can you send a screenshot?”
        </SectionHeading>
        <div className="mt-16 grid gap-20">
          {spotlights.map((spot, index) => (
            <article key={spot.title} className="grid items-center gap-10 lg:grid-cols-2">
              <div className={cn(index % 2 === 1 && 'lg:order-2')}>
                <p className="flex items-center gap-2 text-sm font-semibold text-primary-text">
                  <spot.icon className="size-4" aria-hidden /> {spot.eyebrow}
                </p>
                <h3 className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl">{spot.title}</h3>
                <p className="mt-4 text-muted-foreground">{spot.text}</p>
                <ul className="mt-6 grid gap-2 text-sm">
                  {spot.points.map((point) => (
                    <li key={point} className="flex gap-2">
                      <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" aria-hidden /> {point}
                    </li>
                  ))}
                </ul>
              </div>
              <figure className="relative">
                <div className="halo pointer-events-none absolute inset-[8%] -z-10" aria-hidden />
                <img {...shot(spot.image)} sizes={SIZES.half} alt={spot.alt} loading="lazy" decoding="async" className="shot-frame h-auto w-full rounded-xl" />
              </figure>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
