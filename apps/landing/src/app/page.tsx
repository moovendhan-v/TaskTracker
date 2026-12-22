import { AiSection } from '@/components/sections/ai-section';
import { Faq } from '@/components/sections/faq';
import { Features } from '@/components/sections/features';
import { Hero } from '@/components/sections/hero';
import { Pricing } from '@/components/sections/pricing';
import { SecuritySection } from '@/components/sections/security';
import { SiteFooter } from '@/components/sections/site-footer';
import { SiteHeader } from '@/components/sections/site-header';
import { Spotlights } from '@/components/sections/spotlights';
import { Walkthrough } from '@/components/sections/walkthrough';

export default function HomePage() {
  return (
    <>
      <SiteHeader />
      <main className="overflow-x-clip">
        <Hero />
        <Walkthrough />
        <Features />
        <Spotlights />
        <AiSection />
        <SecuritySection />
        <Pricing />
        <Faq />
      </main>
      <SiteFooter />
    </>
  );
}
