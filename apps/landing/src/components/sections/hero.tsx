import { ArrowRight, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { site } from '@/lib/site';
import { DashboardPreview } from './dashboard-preview';

const pills = ['Projects', 'Sprints', 'Time', 'Chat', 'Docs', 'People', 'Automations', 'Bug reports', 'MCP for AI'];

export function Hero() {
  return (
    <section id="top" className="relative overflow-hidden">
      <div className="aurora pointer-events-none absolute inset-0 -z-20" aria-hidden />
      <div className="hero-grid pointer-events-none absolute inset-0 -z-10 opacity-50" aria-hidden />
      <div className="pointer-events-none absolute -top-48 left-1/4 -z-10 size-[38rem] -translate-x-1/2 rounded-full bg-accent-violet/25 blur-3xl" aria-hidden />
      <div className="pointer-events-none absolute -top-40 right-1/4 -z-10 size-[32rem] translate-x-1/2 rounded-full bg-accent-cyan/20 blur-3xl" aria-hidden />
      <div className="mx-auto max-w-6xl px-4 pt-16 pb-12 sm:px-6 sm:pt-24">
        <div className="mx-auto max-w-3xl text-center">
          <Badge variant="outline" className="glass max-w-full px-3 py-1 text-sm whitespace-normal">
            <Sparkles className="text-accent-cyan" /> Now with an MCP server for Claude and other AI assistants
          </Badge>
          <h1 className="mt-6 text-4xl font-semibold tracking-tight text-balance sm:text-6xl">
            Plan it. Track it. <span className="text-gradient">Ship it.</span>
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-lg text-pretty text-muted-foreground">
            One workspace for your projects, sprints, chat, docs, time and people. Customers report problems from your website, testers file bugs from the browser, and everything lands in the right project.
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Button asChild size="lg" className="btn-grad">
              <a href="#pricing">
                Get it free — self-host it <ArrowRight />
              </a>
            </Button>
            <Button asChild size="lg" variant="outline" className="glass">
              <a href={site.appUrl}>Open the live app</a>
            </Button>
          </div>
          <ul className="mt-8 flex flex-wrap justify-center gap-2" aria-label="What's included">
            {pills.map((pill) => (
              <li key={pill} className="glass rounded-full px-3 py-1 text-xs text-muted-foreground">
                {pill}
              </li>
            ))}
          </ul>
        </div>
        <DashboardPreview />
      </div>
    </section>
  );
}
