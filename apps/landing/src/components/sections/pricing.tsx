import { ArrowRight, Check, Download } from 'lucide-react';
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

// The AWS card is config-driven (see site.ts). In order of preference:
//  1. site.aws.launchStackUrl set  → one-click "Launch on AWS" button (needs an S3 template URL)
//  2. else site.marketplace.enabled → "Get it on AWS Marketplace" button
//  3. else (default)                → manual "download the template, upload it in the console" flow,
//                                     using the template shipped with this site (no S3, no public repo)
const launchStackHref: string = site.aws.launchStackUrl
  ? `https://console.aws.amazon.com/cloudformation/home?region=${site.aws.region}#/stacks/create/review?templateURL=${encodeURIComponent(
      site.aws.launchStackUrl,
    )}&stackName=${site.aws.stackName}`
  : '';
// The console "Create stack" wizard, where the customer uploads the downloaded template.
const consoleCreateHref = `https://console.aws.amazon.com/cloudformation/home?region=${site.aws.region}#/stacks/create`;
const oneClick: boolean = Boolean(launchStackHref);

const awsFeatures = [
  oneClick ? 'One-click launch, no manual setup' : 'Guided CloudFormation setup in a few minutes',
  'Runs in your own AWS account',
  'Encrypted storage, automated backups and self-healing',
  'Everything in self-host, deployed for you',
];

const uploadSteps = [
  'Download the CloudFormation template',
  'Open the AWS CloudFormation console',
  'Create stack → Upload a template file → pick it',
];

export function Pricing() {
  return (
    <section id="pricing" className="scroll-mt-20 border-t bg-muted/30 py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeading eyebrow="Pricing" title="Everything included. Free.">
          Two ways to run TaskFlow — both free, both with every feature and no seats to count. Self-host it today, or deploy it to your own AWS account{oneClick ? ' in one click' : ' with CloudFormation'}.
        </SectionHeading>

        <div className="mx-auto mt-14 grid max-w-4xl items-stretch gap-6 md:grid-cols-2">
          {/* Self-host — available now */}
          <Card className="relative flex flex-col overflow-hidden p-8">
            <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-accent-violet to-accent-cyan" aria-hidden />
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

          {/* Deploy to AWS — config-driven (site.aws.launchStackUrl, then site.marketplace.enabled, else manual) */}
          <Card className="relative flex flex-col overflow-hidden p-8">
            <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-accent-violet to-accent-cyan" aria-hidden />
            <div className="flex items-center justify-between gap-4">
              <h3 className="text-lg font-semibold">Deploy to AWS</h3>
              <Badge variant="default">Available now</Badge>
            </div>
            <p className="mt-6 flex items-baseline gap-2">
              <span className="text-5xl font-semibold tracking-tight">{site.price.amount}</span>
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {oneClick
                ? 'One-click launch with CloudFormation. AWS infrastructure is billed separately by AWS.'
                : 'Deploy with CloudFormation into your own AWS account. AWS infrastructure is billed separately by AWS.'}
            </p>
            <ul className="mt-8 grid gap-3 text-sm">
              {awsFeatures.map((item) => (
                <li key={item} className="flex gap-3">
                  <Check className="mt-0.5 size-4 shrink-0 text-good" aria-hidden /> {item}
                </li>
              ))}
            </ul>

            {oneClick || site.marketplace.enabled ? null : (
              <ol className="mt-8 grid gap-2 text-xs leading-relaxed text-muted-foreground">
                {uploadSteps.map((step, i) => (
                  <li key={step} className="flex gap-2">
                    <span className="font-medium text-foreground">{i + 1}.</span> {step}
                  </li>
                ))}
              </ol>
            )}

            <div className="mt-auto pt-8">
              {oneClick ? (
                <Button asChild size="lg" className="w-full">
                  <a href={launchStackHref} target="_blank" rel="noopener noreferrer">
                    Launch on AWS <ArrowRight />
                  </a>
                </Button>
              ) : site.marketplace.enabled ? (
                <Button asChild size="lg" className="w-full">
                  <a href={site.marketplace.url} rel="noopener">
                    Get it on AWS Marketplace <ArrowRight />
                  </a>
                </Button>
              ) : (
                <div className="grid gap-3">
                  <Button asChild size="lg" className="w-full">
                    <a href={site.aws.templatePath} download>
                      <Download /> Download template
                    </a>
                  </Button>
                  <Button asChild size="lg" variant="outline" className="w-full">
                    <a href={consoleCreateHref} target="_blank" rel="noopener noreferrer">
                      Open AWS console <ArrowRight />
                    </a>
                  </Button>
                </div>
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
