import { Logo } from '@/components/common/logo';
import { ThemeToggle } from '@/components/common/theme-toggle';
import { MobileMenu } from '@/components/sections/mobile-menu';
import { Button } from '@/components/ui/button';
import { sections } from '@/lib/sections';
import { site } from '@/lib/site';

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/70">
      <div className="relative mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 sm:px-6">
        <a href="/#top" aria-label={`${site.name} home`} className="shrink-0 rounded-md">
          <Logo />
        </a>
        {/* Seven links fit from 1024px; narrower screens use the menu button. */}
        <nav aria-label="Sections" className="hidden flex-1 items-center gap-1 lg:flex">
          {sections.map((section) => (
            <a key={section.href} href={section.href} className="rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
              {section.label}
            </a>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <ThemeToggle />
          <Button asChild size="sm" className="hidden sm:inline-flex">
            <a href="/#pricing">Get TaskFlow</a>
          </Button>
          <MobileMenu />
        </div>
      </div>
    </header>
  );
}
