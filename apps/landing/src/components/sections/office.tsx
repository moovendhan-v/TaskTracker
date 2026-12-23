import { Armchair, Headphones, LayoutGrid, type LucideIcon } from 'lucide-react';
import { SectionHeading } from '@/components/common/section-heading';
import { shot, SIZES } from '@/lib/shots';

const points: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: LayoutGrid, title: 'Your own floor plan', text: 'Draw rooms and desk areas for each team, flat or isometric.' },
  { icon: Headphones, title: 'Walk in to talk', text: 'Walk into a meeting room, then join its huddle or its room chat in one click.' },
  { icon: Armchair, title: 'See who is around', text: 'Status and presence at a glance: available, focused or away.' },
];

/** A light section with a soft wash of the accent behind the office floor. */
export function Office() {
  return (
    <section id="office" className="relative isolate scroll-mt-20 overflow-hidden border-t bg-sidebar py-20 sm:py-28">
      <div className="pointer-events-none absolute top-1/3 left-1/2 -z-10 h-[28rem] w-[56rem] max-w-full -translate-x-1/2 rounded-full bg-primary-soft blur-3xl" aria-hidden />
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeading eyebrow="Virtual office" title="Work together. Like in the office.">
          A floor for your remote team, with rooms you can walk into. No extra app for calls.
        </SectionHeading>
        <figure className="mx-auto mt-14 max-w-5xl overflow-hidden rounded-2xl border bg-zinc-950 shadow-2xl shadow-black/15">
          <img
            {...shot('app-office')}
            sizes={SIZES.full}
            alt="TaskFlow's office floor with desk areas, meeting rooms, a focus area and a lounge"
            loading="lazy"
            decoding="async"
            className="h-auto w-full"
          />
        </figure>
        <ul className="mx-auto mt-12 grid max-w-5xl gap-8 sm:grid-cols-3">
          {points.map(({ icon: Icon, title, text }) => (
            <li key={title} className="text-center sm:text-left">
              <Icon className="mx-auto size-6 text-primary sm:mx-0" aria-hidden />
              <h3 className="mt-3 font-semibold">{title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{text}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
