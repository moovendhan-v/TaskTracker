import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './globals.css';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { site } from '@/lib/site';

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: `${site.name}: projects, sprints, chat and docs in one workspace`,
  description: site.description,
  icons: { icon: '/favicon.svg' },
  openGraph: { title: `${site.name}: ${site.tagline}`, description: site.description, url: site.url, siteName: site.name, type: 'website', images: ['/shots/bug.webp'] },
  twitter: { card: 'summary_large_image', title: `${site.name}: ${site.tagline}`, description: site.description },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#09090b' },
  ],
};

// Applies the saved theme before the first paint, so there is no flash. The marketing site is
// dark-first: with no saved choice it defaults to dark (the toggle still switches to light).
const noFlashTheme = `(function(){try{var t=localStorage.getItem('theme');var d=t?t!=='light':true;document.documentElement.classList.toggle('dark',d);}catch(e){document.documentElement.classList.add('dark');}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: noFlashTheme }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
