import { AiSection } from '@/components/sections/ai-section';
import { Faq } from '@/components/sections/faq';
import { Features } from '@/components/sections/features';
import { Hero } from '@/components/sections/hero';
import { Office } from '@/components/sections/office';
import { Pricing } from '@/components/sections/pricing';
import { SecuritySection } from '@/components/sections/security';
import { SiteFooter } from '@/components/sections/site-footer';
import { SiteHeader } from '@/components/sections/site-header';
import { Spotlights } from '@/components/sections/spotlights';
import { DocsSection } from '@/components/sections/docs-section';
import { Walkthrough } from '@/components/sections/walkthrough';

export default function HomePage() {
  return (
    <>
      <SiteHeader />
      <main className="overflow-x-clip">
        <Hero />
        <Features />
        <Office />
        <Spotlights />
        <AiSection />
        <DocsSection />
        <Walkthrough />
        <SecuritySection />
        <Pricing />
        <Faq />
      </main>
      <SiteFooter />
    </>
  );
}
