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

export const viewport: Viewport = { themeColor: '#ea580c' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
