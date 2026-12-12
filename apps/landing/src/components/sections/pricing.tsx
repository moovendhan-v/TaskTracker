import { ArrowRight, Check } from 'lucide-react';
import { SectionHeading } from '@/components/common/section-heading';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { site } from '@/lib/site';

const selfHostFeatures = [
  'Every feature: projects, sprints, chat, docs, time and HR',
  'Website widget and browser extension for bug reports',
  'Automations and live notifications',
  'MCP and UTCP server for AI assistants',
  'Roles, policies, passkeys and audit log',
  'Runs on your own server or cloud — your data stays yours',
];

const marketplaceFeatures = [
  'One-click launch, no manual setup',
  'Runs in your own AWS account',
  'Encrypted storage, automated backups and self-healing',
  'Everything in self-host, deployed for you',
];

// Flip site.marketplace.enabled to switch the AWS card from “coming soon” to a live call to action.
const marketplaceEnabled: boolean = site.marketplace.enabled;

export function Pricing() {
  return (
    <section id="pricing" className="scroll-mt-20 border-t bg-muted/30 py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeading eyebrow="Pricing" title="Everything included. Free.">
          Two ways to run TaskFlow — both free, both with every feature and no seats to count. Self-host it today, or launch it from AWS Marketplace{marketplaceEnabled ? '' : ' soon'}.
        </SectionHeading>

        <div className="mx-auto mt-14 grid max-w-4xl items-stretch gap-6 md:grid-cols-2">
          {/* Self-host — available now */}
          <Card className="relative flex flex-col overflow-hidden p-8">
            <div className="absolute inset-x-0 top-0 h-1 bg-primary" aria-hidden />
            <div className="flex items-center justify-between gap-4">
              <h3 className="text-lg font-semibold">Self-host</h3>
              <Badge variant="default">Available now</Badge>
            </div>
            <p className="mt-6 flex items-baseline gap-2">
              <span className="text-5xl font-semibold tracking-tight">{site.price.amount}</span>
              {site.price.unit ? <span className="text-muted-foreground">{site.price.unit}</span> : null}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">{site.price.note}. You only pay for the server it runs on.</p>
            <ul className="mt-8 grid gap-3 text-sm">
              {selfHostFeatures.map((item) => (
                <li key={item} className="flex gap-3">
                  <Check className="mt-0.5 size-4 shrink-0 text-good" aria-hidden /> {item}
                </li>
              ))}
            </ul>
            <pre className="mt-8 overflow-x-auto rounded-lg border bg-muted/50 p-4 text-xs leading-relaxed text-muted-foreground">
              <code>{'docker compose pull\ndocker compose up -d'}</code>
            </pre>
            <Button asChild size="lg" className="mt-6 w-full">
              <a href={site.selfHostUrl} rel="noopener">
                Get the self-host guide <ArrowRight />
              </a>
            </Button>
          </Card>

          {/* AWS Marketplace — coming soon (flips to live via site.marketplace.enabled) */}
          <Card className={`relative flex flex-col overflow-hidden p-8 ${marketplaceEnabled ? '' : 'border-dashed'}`}>
            <div className={`absolute inset-x-0 top-0 h-1 ${marketplaceEnabled ? 'bg-primary' : 'bg-border-strong'}`} aria-hidden />
            <div className="flex items-center justify-between gap-4">
              <h3 className="text-lg font-semibold">AWS Marketplace</h3>
              <Badge variant={marketplaceEnabled ? 'default' : 'muted'}>{marketplaceEnabled ? 'Available now' : 'Coming soon'}</Badge>
            </div>
            <p className="mt-6 flex items-baseline gap-2">
              <span className="text-5xl font-semibold tracking-tight">{site.price.amount}</span>
            </p>
            <p className="mt-1 text-sm text-muted-foreground">One-click launch with CloudFormation. AWS infrastructure is billed separately by AWS.</p>
            <ul className="mt-8 grid gap-3 text-sm">
              {marketplaceFeatures.map((item) => (
                <li key={item} className="flex gap-3">
                  <Check className="mt-0.5 size-4 shrink-0 text-good" aria-hidden /> {item}
                </li>
              ))}
            </ul>
            <div className="mt-auto pt-8">
              {marketplaceEnabled ? (
                <Button asChild size="lg" className="w-full">
                  <a href={site.marketplace.url} rel="noopener">
                    Get it on AWS Marketplace <ArrowRight />
                  </a>
                </Button>
              ) : (
                <Button size="lg" variant="outline" className="w-full" disabled>
                  Coming soon
                </Button>
              )}
            </div>
          </Card>
        </div>

        <p className="mt-8 text-center text-sm text-muted-foreground">
          Want to look around first?{' '}
          <a href={site.appUrl} className="text-primary underline-offset-4 hover:underline">
            Open the live app
          </a>
        </p>
      </div>
    </section>
  );
}
