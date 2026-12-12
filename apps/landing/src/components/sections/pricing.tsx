import { ArrowRight, Check } from 'lucide-react';
import { SectionHeading } from '@/components/common/section-heading';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { site } from '@/lib/site';

const included = [
  'Every feature: projects, sprints, chat, docs, time and HR',
  'Website widget and browser extension for bug reports',
  'Automations and live notifications',
  'MCP and UTCP server for AI assistants',
  'Roles, policies, passkeys and audit log',
  'Runs on your own server or cloud — your data stays yours',
];

// Flip site.marketplace.enabled to switch the card back to the AWS Marketplace call to action.
const marketplaceEnabled: boolean = site.marketplace.enabled;

export function Pricing() {
  return (
    <section id="pricing" className="scroll-mt-20 border-t bg-muted/30 py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeading eyebrow="Pricing" title="Everything included. Free.">
          {marketplaceEnabled
            ? 'Launch TaskFlow from AWS Marketplace at no software cost. No seats to count, no feature tiers — you only pay AWS for the infrastructure it runs in your own account.'
            : 'Self-host the whole platform with Docker at no software cost. No seats to count, no feature tiers — it runs on your own server, and your data stays yours.'}
        </SectionHeading>
        <Card className="relative mx-auto mt-14 max-w-lg overflow-hidden p-8">
          <div className="absolute inset-x-0 top-0 h-1 bg-primary" aria-hidden />
          <div className="flex items-center justify-between gap-4">
            <h3 className="text-lg font-semibold">{marketplaceEnabled ? 'TaskFlow on AWS' : 'TaskFlow self-hosted'}</h3>
            <Badge variant="muted">{marketplaceEnabled ? 'AWS Marketplace' : 'Docker'}</Badge>
          </div>
          <p className="mt-6 flex items-baseline gap-2">
            <span className="text-5xl font-semibold tracking-tight">{site.price.amount}</span>
            {site.price.unit ? <span className="text-muted-foreground">{site.price.unit}</span> : null}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {marketplaceEnabled
              ? `${site.price.note}. AWS infrastructure is billed separately by AWS.`
              : `${site.price.note}. You only pay for the server it runs on.`}
          </p>
          <ul className="mt-8 grid gap-3 text-sm">
            {included.map((item) => (
              <li key={item} className="flex gap-3">
                <Check className="mt-0.5 size-4 shrink-0 text-good" aria-hidden /> {item}
              </li>
            ))}
          </ul>

          {!marketplaceEnabled && (
            <pre className="mt-8 overflow-x-auto rounded-lg border bg-muted/50 p-4 text-xs leading-relaxed text-muted-foreground">
              <code>{'docker compose pull\ndocker compose up -d'}</code>
            </pre>
          )}

          <Button asChild size="lg" className="mt-6 w-full">
            {marketplaceEnabled ? (
              <a href={site.marketplace.url} rel="noopener">
                Get it on AWS Marketplace <ArrowRight />
              </a>
            ) : (
              <a href={site.selfHostUrl} rel="noopener">
                Get the self-host guide <ArrowRight />
              </a>
            )}
          </Button>
          <p className="mt-3 text-center text-xs text-muted-foreground">
            Want to look around first?{' '}
            <a href={site.appUrl} className="text-primary underline-offset-4 hover:underline">
              Open the live app
            </a>
          </p>
        </Card>
      </div>
    </section>
  );
}
