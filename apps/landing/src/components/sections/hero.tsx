import { ArrowRight, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { site } from '@/lib/site';
import { DashboardPreview } from './dashboard-preview';

const pills = ['Projects', 'Sprints', 'Time', 'Chat', 'Docs', 'People', 'Automations', 'Bug reports', 'MCP for AI'];

/**
 * Cinematic hero: a near-black stage with a beam of light fanning down from the top centre and a
 * lens flare where it meets the product preview. Forced to the dark palette (the `dark` class) so it
 * reads the same whichever theme the rest of the page is in.
 */
export function Hero() {
  return (
    <section id="top" className="dark relative isolate overflow-hidden bg-[#050509] text-foreground">
      {/* The light: a small source at the top, a beam fanning down from it, and a soft bloom where it
          lands on the product's top edge. */}
      <div className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[62rem]" aria-hidden>
        <div className="hero-beam absolute top-0 left-1/2 h-[58rem] w-[56rem] max-w-[120vw] -translate-x-1/2 opacity-80" />
        <div className="hero-star absolute top-[1.5rem] left-1/2 h-16 w-16 -translate-x-1/2 rounded-full" />
        <div className="hero-flare absolute top-[33rem] left-1/2 h-20 w-[64rem] max-w-[92vw] -translate-x-1/2 rounded-[50%] opacity-80" />
      </div>
      <div className="hero-grid pointer-events-none absolute inset-0 -z-20 opacity-20" aria-hidden />

      <div className="mx-auto max-w-6xl px-4 pt-20 pb-16 sm:px-6 sm:pt-28">
        <div className="max-w-2xl">
          <Badge variant="outline" className="glass max-w-full px-3 py-1 text-sm whitespace-normal">
            <Sparkles className="text-accent-cyan" /> Now with an MCP server for Claude and other AI assistants
          </Badge>
          <h1 className="mt-6 text-5xl font-semibold tracking-tight text-balance sm:text-7xl">
            Plan it. Track it. <span className="text-gradient">Ship it.</span>
          </h1>
          <p className="mt-6 max-w-xl text-lg text-pretty text-muted-foreground">
            One workspace for your projects, sprints, chat, docs, time and people. Customers report problems from your website, testers file bugs from the browser, and everything lands in the right project.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Button asChild size="lg" className="btn-grad">
              <a href="#pricing">
                Get it free — self-host it <ArrowRight />
              </a>
            </Button>
            <Button asChild size="lg" variant="outline" className="glass">
              <a href={site.appUrl}>Open the live app</a>
            </Button>
          </div>
        </div>

        <DashboardPreview />

        <ul className="mt-10 flex flex-wrap justify-center gap-2" aria-label="What's included">
          {pills.map((pill) => (
            <li key={pill} className="glass rounded-full px-3 py-1 text-xs text-muted-foreground">
              {pill}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
