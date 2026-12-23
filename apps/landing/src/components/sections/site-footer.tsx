import { CurrentYear } from '@/components/common/current-year';
import { Logo } from '@/components/common/logo';
import { Button } from '@/components/ui/button';
import { sections } from '@/lib/sections';
import { site } from '@/lib/site';

const resources = [
  { label: 'Open the live app', href: site.appUrl },
  { label: 'Self-host with Docker', href: site.selfHostUrl },
  { label: 'AWS CloudFormation template', href: site.aws.templatePath },
] as const;

export function SiteFooter() {
  return (
    <footer className="dark relative isolate overflow-hidden border-t bg-background text-foreground">
      <div className="beam pointer-events-none absolute inset-x-0 top-0 -z-10 h-[40rem]" aria-hidden />
      <div className="beam-core pointer-events-none absolute top-0 left-1/2 -z-10 h-72 w-px -translate-x-1/2" aria-hidden />
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="flex flex-col items-center gap-6 px-2 pt-24 pb-16 text-center sm:pt-32">
          <h2 className="text-4xl font-semibold tracking-tight text-balance sm:text-6xl">
            Ship your next release
            <br />
            with <span className="text-primary">TaskFlow</span>.
          </h2>
          <p className="max-w-xl text-lg text-pretty text-muted-foreground">Everything your team needs, in one simple app. Free to self-host.</p>
          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            <Button asChild size="lg">
              <a href="/#pricing">Get TaskFlow</a>
            </Button>
            <Button asChild size="lg" variant="outline" className="bg-card/50 backdrop-blur">
              <a href={site.appUrl}>Open the live app</a>
            </Button>
          </div>
        </div>

        <div className="mt-12 grid gap-10 sm:grid-cols-[1.4fr_1fr_1fr]">
          <div className="space-y-3">
            <a href="/#top" aria-label={`${site.name}, back to top`} className="inline-flex rounded-md">
              <Logo className="text-foreground" />
            </a>
            <p className="max-w-xs text-sm text-muted-foreground">{site.tagline}</p>
          </div>
          <nav aria-label="Product">
            <h3 className="text-sm font-medium">Product</h3>
            <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
              {sections.map((section) => (
                <li key={section.href}>
                  <a href={section.href} className="hover:text-foreground">
                    {section.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <nav aria-label="Resources">
            <h3 className="text-sm font-medium">Resources</h3>
            <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
              {resources.map((link) => (
                <li key={link.href}>
                  <a href={link.href} className="hover:text-foreground">
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        <div className="mt-12 flex flex-col gap-2 border-t pt-6 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>
            © <CurrentYear /> {site.name}. All rights reserved.
          </p>
          <a href={site.url} className="break-all hover:text-foreground">
            {site.url.replace('https://', '')}
          </a>
        </div>
      </div>
    </footer>
  );
}
