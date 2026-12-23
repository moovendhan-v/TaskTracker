import { ArrowRight, Sparkles } from 'lucide-react';
import { preload } from 'react-dom';
import { Button } from '@/components/ui/button';
import { shot, SIZES } from '@/lib/shots';
import { site } from '@/lib/site';

const modules = ['Projects', 'Sprints', 'Time', 'Chat', 'Office', 'Docs & slides', 'People', 'Automations', 'Bug reports', 'MCP for AI'];

/** Dark, whatever the site theme: a beam of the accent lights the product from above. */
export function Hero() {
  const hero = shot('app-home');
  // The largest paint on the page: start it from <head>, before the stylesheet and fonts are in.
  preload(hero.src, { as: 'image', imageSrcSet: hero.srcSet, imageSizes: SIZES.full, fetchPriority: 'high' });
  return (
    <section id="top" className="dark relative isolate overflow-hidden bg-background text-foreground">
      <div className="beam pointer-events-none absolute inset-0 -z-10" aria-hidden />
      <div className="beam-core pointer-events-none absolute top-0 left-1/2 -z-10 h-[34rem] w-px -translate-x-1/2 sm:w-0.5" aria-hidden />
      <div className="hero-grid pointer-events-none absolute inset-0 -z-10 opacity-25" aria-hidden />

      <div className="mx-auto max-w-6xl px-4 pt-16 sm:px-6 sm:pt-24">
        <div className="max-w-2xl">
          <p className="inline-flex items-center gap-2 rounded-full border bg-card/60 px-3 py-1 text-sm text-muted-foreground backdrop-blur">
            <Sparkles className="size-4 text-primary" aria-hidden /> Now with an MCP server for Claude and other AI assistants
          </p>
          <h1 className="mt-6 text-5xl font-semibold tracking-tight text-balance sm:text-7xl">
            Plan it. Track it.
            <br />
            <span className="text-primary">Ship it.</span>
          </h1>
          <p className="mt-6 max-w-xl text-lg text-pretty text-muted-foreground">
            One workspace for your projects, sprints, chat, docs, time and people. Customers report problems from your website, testers file bugs from the browser, and everything lands in the right project.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Button asChild size="lg">
              <a href="#pricing">
                Get it free — self-host it <ArrowRight />
              </a>
            </Button>
            <Button asChild size="lg" variant="outline" className="bg-card/50 backdrop-blur">
              <a href={site.appUrl}>Open the live app</a>
            </Button>
          </div>
        </div>

        <figure className="relative mt-16 sm:mt-20">
          <div className="halo pointer-events-none absolute inset-x-[10%] -top-10 -z-10 h-2/3" aria-hidden />
          <img
            src={hero.src}
            srcSet={hero.srcSet}
            sizes={SIZES.full}
            alt="TaskFlow's home dashboard: open, overdue and due tasks, hours logged, and every project's progress"
            width={hero.width}
            height={hero.height}
            fetchPriority="high"
            decoding="async"
            className="shot-frame h-auto w-full rounded-t-xl sm:rounded-t-2xl"
          />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-background to-transparent" aria-hidden />
        </figure>
      </div>

      <div className="relative border-t bg-background">
        <ul className="mx-auto flex max-w-6xl flex-wrap justify-center gap-x-6 gap-y-2 px-4 py-6 text-sm text-muted-foreground sm:px-6" aria-label="What's included">
          {modules.map((name) => (
            <li key={name}>{name}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}
