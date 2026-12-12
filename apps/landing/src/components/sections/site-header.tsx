import { Logo } from '@/components/common/logo';
import { Button } from '@/components/ui/button';
import { site } from '@/lib/site';

const links = [
  ['Walkthrough', '#walkthrough'],
  ['Features', '#features'],
  ['Bug reports', '#bug-reports'],
  ['AI', '#ai'],
  ['Security', '#security'],
  ['Pricing', '#pricing'],
  ['FAQ', '#faq'],
] as const;

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/70">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4 sm:px-6">
        <a href="#top" aria-label={`${site.name} home`}>
          <Logo />
        </a>
        <nav aria-label="Sections" className="hidden flex-1 items-center gap-1 md:flex">
          {links.map(([label, href]) => (
            <a key={href} href={href} className="rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
              {label}
            </a>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
            <a href={site.appUrl}>Sign in</a>
          </Button>
          <Button asChild size="sm">
            <a href="#pricing">Get TaskFlow</a>
          </Button>
        </div>
      </div>
    </header>
  );
}
