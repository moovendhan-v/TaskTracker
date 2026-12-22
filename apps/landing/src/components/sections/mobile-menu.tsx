'use client';

import { Menu, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { sections } from '@/lib/sections';
import { site } from '@/lib/site';

/** The section links for screens too narrow for the header nav. Closes on a link, Escape or an outside tap. */
export function MobileMenu() {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      toggle.current?.focus();
    };
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  return (
    <div ref={root} className="lg:hidden">
      <Button
        ref={toggle}
        variant="ghost"
        size="icon"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={open ? 'Close menu' : 'Open menu'}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? <X /> : <Menu />}
      </Button>
      <nav
        id={panelId}
        aria-label="Sections"
        hidden={!open}
        className="absolute inset-x-0 top-16 border-b bg-background px-4 pb-4 shadow-lg sm:px-6"
      >
        <ul className="mx-auto grid max-w-6xl gap-1 pt-2">
          {sections.map((section) => (
            <li key={section.href}>
              <a href={section.href} onClick={() => setOpen(false)} className="block rounded-md px-3 py-3 text-base hover:bg-muted">
                {section.label}
              </a>
            </li>
          ))}
          <li className="mt-2 border-t pt-3">
            <a href={site.appUrl} className="block rounded-md px-3 py-3 text-base font-medium hover:bg-muted">
              Open the live app
            </a>
          </li>
        </ul>
      </nav>
    </div>
  );
}
