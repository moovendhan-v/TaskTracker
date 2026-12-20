import { Logo } from '@/components/common/logo';
import { Button } from '@/components/ui/button';
import { site } from '@/lib/site';

export function SiteFooter() {
  return (
    <footer className="border-t">
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="gradient-ring relative flex flex-col items-center gap-6 overflow-hidden rounded-3xl px-6 py-14 text-center">
          <div className="aurora pointer-events-none absolute inset-0 -z-10 opacity-70" aria-hidden />
          <h2 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
            Everything your team needs. <span className="text-gradient">One simple app.</span>
          </h2>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Button asChild size="lg" className="btn-grad">
              <a href="#pricing">Get TaskFlow</a>
            </Button>
            <Button asChild size="lg" variant="outline" className="glass">
              <a href={site.appUrl}>Open the live app</a>
            </Button>
          </div>
        </div>
        <div className="mt-12 flex flex-col items-center justify-between gap-4 text-sm text-muted-foreground sm:flex-row">
          <Logo className="text-foreground" />
          <p>
            <a href={site.url} className="hover:text-foreground">
              {site.url.replace('https://', '')}
            </a>
          </p>
          <p>© {new Date().getFullYear()} {site.name}</p>
        </div>
      </div>
    </footer>
  );
}
