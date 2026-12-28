import { ArrowRight, CircleDot, Eye, Route, Workflow } from 'lucide-react';
import { SectionHeading } from '@/components/common/section-heading';
import { Button } from '@/components/ui/button';
import { shot, SIZES } from '@/lib/shots';
import { site } from '@/lib/site';

const points = [
  { icon: Workflow, title: 'Drawn from text', text: 'Diagrams, slides, databases and APIs are a few lines of Markdown in the page. No picture files to keep up to date.' },
  { icon: CircleDot, title: 'Tasks stay live', text: 'Write #12, or list what is open. Title, status and due date change on the page as the work moves.' },
  { icon: Route, title: 'Take a tour', text: 'One button walks a new teammate through the page, topic by topic, and reads it aloud.' },
  { icon: Eye, title: 'Only what you may see', text: 'Each reader gets only the tasks they have access to. For any other task, the page says it is not available.' },
];

export function DocsSection() {
  return (
    <section id="docs" className="scroll-mt-20 py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeading eyebrow="Md2Magic built in" title="Docs that show the system and the work">
          Every docs page opens in Md2Magic: text, diagrams and slides on one canvas, with your real tasks in between. From version 0.2.
        </SectionHeading>
        <img
          {...shot('app-md2magic')}
          sizes={SIZES.full}
          alt="A TaskFlow page in its Md2Magic tab: a task card in progress, a list of open tasks and a diagram"
          loading="lazy"
          decoding="async"
          className="mt-14 h-auto w-full rounded-xl border shadow-2xl"
        />
        <ul className="mt-12 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
          {points.map(({ icon: Icon, title, text }) => (
            <li key={title}>
              <Icon className="size-5 text-primary-text" aria-hidden />
              <h3 className="mt-3 font-semibold">{title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{text}</p>
            </li>
          ))}
        </ul>
        <p className="mt-10 flex justify-center">
          <Button asChild variant="outline" size="lg">
            <a href={site.md2magicUrl}>
              See Md2Magic <ArrowRight />
            </a>
          </Button>
        </p>
      </div>
    </section>
  );
}
