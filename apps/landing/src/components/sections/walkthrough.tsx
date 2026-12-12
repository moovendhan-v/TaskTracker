import { SectionHeading } from '@/components/common/section-heading';
import { Card } from '@/components/ui/card';

// The product walkthrough, embedded from YouTube's privacy-enhanced domain (no cookies until play).
const YOUTUBE_ID = 'G7ufm1K3i7U';

/**
 * A narrated product walkthrough embedded from YouTube. Framed in a browser-chrome card to match
 * the rest of the page.
 */
export function Walkthrough() {
  return (
    <section id="walkthrough" className="scroll-mt-20 border-t bg-muted/30 py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeading eyebrow="Walkthrough" title="See TaskFlow in action">
          A quick tour through planning work, running a sprint, chatting with your team, and letting AI help — all in one place.
        </SectionHeading>

        <div className="relative mx-auto mt-14 max-w-5xl">
          <div className="absolute -inset-x-6 -inset-y-4 -z-10 rounded-[2rem] bg-gradient-to-b from-primary-soft to-transparent blur-2xl" aria-hidden />
          <Card className="overflow-hidden rounded-2xl shadow-2xl shadow-black/10">
            <div className="flex h-10 items-center gap-2 border-b bg-muted/60 px-4">
              <span className="size-3 rounded-full bg-border-strong" />
              <span className="size-3 rounded-full bg-border-strong" />
              <span className="size-3 rounded-full bg-border-strong" />
              <span className="mx-auto rounded-md bg-background px-3 py-0.5 font-mono text-xs text-muted-foreground">TaskFlow product walkthrough</span>
            </div>
            <div className="aspect-video w-full bg-black">
              <iframe
                className="h-full w-full"
                src={`https://www.youtube-nocookie.com/embed/${YOUTUBE_ID}?rel=0`}
                title="TaskFlow product walkthrough"
                loading="lazy"
                referrerPolicy="strict-origin-when-cross-origin"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
              />
            </div>
          </Card>
        </div>
      </div>
    </section>
  );
}
