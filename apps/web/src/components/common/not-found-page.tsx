import { Link } from '@tanstack/react-router';
import { useEffect } from 'react';
import { documentTitle, NOT_FOUND_TITLE } from '@/app/page-titles';
import { Logo } from '@/components/common/logo';
import { Button } from '@/components/ui/button';

/** An address that matches no page: say so, and offer the way home. */
export function NotFoundPage() {
  useEffect(() => {
    document.title = documentTitle(NOT_FOUND_TITLE);
  }, []);
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 px-6 py-16 text-center">
      <Link to="/" aria-label="TaskFlow home" className="rounded-md">
        <Logo />
      </Link>
      <div className="space-y-2">
        <p className="font-mono text-sm text-muted-foreground">404</p>
        <h1 className="text-2xl font-semibold tracking-tight text-balance">We couldn’t find that page</h1>
        <p className="max-w-md text-sm text-muted-foreground text-pretty">The link may be old, or the address mistyped. If you followed a link to a task or doc, it may have been moved or deleted.</p>
      </div>
      <Button asChild>
        <Link to="/">Go to your workspace</Link>
      </Button>
    </main>
  );
}
