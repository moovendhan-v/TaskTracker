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
    <footer className="border-t">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="flex flex-col items-center gap-6 rounded-2xl bg-sidebar px-6 py-12 text-center">
          <h2 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">Everything your team needs. One simple app.</h2>
          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            <Button asChild size="lg">
              <a href="/#pricing">Get TaskFlow</a>
            </Button>
            <Button asChild size="lg" variant="outline">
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
