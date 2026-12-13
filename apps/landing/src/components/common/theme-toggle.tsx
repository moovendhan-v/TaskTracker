'use client';

import { Moon, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';

/**
 * Light/dark toggle. The real theme is applied before paint by the inline script in layout.tsx
 * (reads localStorage, falls back to the OS preference), so this only reflects and flips it.
 */
export function ThemeToggle() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');

  // After mount, sync to whatever the no-flash script already set on <html>.
  useEffect(() => {
    setTheme(document.documentElement.classList.contains('dark') ? 'dark' : 'light');
  }, []);

  function toggle() {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.classList.toggle('dark', next === 'dark');
    try {
      localStorage.setItem('theme', next);
    } catch {
      // ignore (private mode / blocked storage)
    }
  }

  const label = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';

  return (
    <Button variant="ghost" size="icon" onClick={toggle} aria-label={label} title={label} suppressHydrationWarning>
      {theme === 'dark' ? <Sun /> : <Moon />}
    </Button>
  );
}
