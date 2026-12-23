import type { Metadata } from 'next';
import { SiteFooter } from '@/components/sections/site-footer';
import { SiteHeader } from '@/components/sections/site-header';
import { Button } from '@/components/ui/button';
import { site } from '@/lib/site';

export const metadata: Metadata = {
  title: `Page not found · ${site.name}`,
  description: `This page doesn't exist. Head back to ${site.name}: projects, sprints, chat and docs in one workspace.`,
  robots: { index: false },
};

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main className="overflow-x-clip">
        <section className="mx-auto flex max-w-2xl flex-col items-center px-4 py-24 text-center sm:px-6 sm:py-32">
          <p className="font-mono text-sm text-primary-text">404</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-balance sm:text-4xl">We couldn’t find that page</h1>
          <p className="mt-4 text-muted-foreground text-pretty">The link may be old, or the address mistyped. Everything about {site.name} is on the home page.</p>
          <div className="mt-8 flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            <Button asChild size="lg">
              <a href="/">Back to the home page</a>
            </Button>
            <Button asChild size="lg" variant="outline">
              <a href={site.appUrl}>Open the live app</a>
            </Button>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
