import { ExternalLinkIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { MD2MAGIC_ORIGIN, MD2MAGIC_VIEW_URL } from '@taskflow/shared-types';
import { Button } from '@/components/ui/button';
import { resolvedTheme } from '@/core/preferences/appearance';
import { usePreferences } from '@/core/preferences/use-preferences';
import { md2magicFile } from '../lib/md2magic-file';

/** How long the page may take to load before we say that it can't be reached. */
const PATIENCE = 15_000;
/** Changes wait for a pause in typing, because the page and its diagrams are drawn again. */
const PAUSE = 500;

/**
 * A doc in Md2Magic: its text, slides and diagrams on one page, with a tour that reads it aloud.
 * Md2Magic runs in a frame from its own address. The text is handed to that frame in the browser,
 * once it says that it is ready, and only to that address.
 */
export function Md2MagicView({ title, content }: { title: string; content: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<'loading' | 'ready' | 'unreachable'>('loading');
  const dark = resolvedTheme(usePreferences().theme) === 'dark';
  const send = useRef(() => {});
  useEffect(() => {
    send.current = () => frame.current?.contentWindow?.postMessage(md2magicFile(title, content, dark), MD2MAGIC_ORIGIN);
  });

  useEffect(() => {
    const onMessage = ({ source, origin, data }: MessageEvent<unknown>) => {
      if (origin !== MD2MAGIC_ORIGIN || !source || source !== frame.current?.contentWindow) return;
      if ((data as { type?: unknown } | null)?.type !== 'md2magic:ready') return;
      setState('ready');
      send.current();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    if (state !== 'loading') return;
    const timer = setTimeout(() => setState('unreachable'), PATIENCE);
    return () => clearTimeout(timer);
  }, [state, attempt]);

  useEffect(() => {
    if (state !== 'ready') return;
    const timer = setTimeout(() => send.current(), PAUSE);
    return () => clearTimeout(timer);
  }, [state, title, content]);
  useEffect(() => {
    if (state === 'ready') send.current();
  }, [state, dark]);

  return (
    <div className="relative size-full">
      {state === 'unreachable' ? (
        <div role="alert" className="absolute inset-0 z-10 grid place-content-center justify-items-center gap-3 bg-background p-6 text-center">
          <p className="font-medium">Md2Magic can't be reached</p>
          <p className="max-w-sm text-sm text-muted-foreground">Your page is safe here. Check your connection, or whether something blocks {new URL(MD2MAGIC_ORIGIN).host}.</p>
          <div className="flex gap-2">
            <Button onClick={() => { setState('loading'); setAttempt(attempt + 1); }}>Try again</Button>
            <Button variant="outline" asChild>
              <a href={MD2MAGIC_ORIGIN} target="_blank" rel="noopener noreferrer">Open Md2Magic <ExternalLinkIcon /></a>
            </Button>
          </div>
        </div>
      ) : state === 'loading' ? (
        <div role="status" className="absolute inset-0 z-10 grid place-items-center bg-background text-sm text-muted-foreground">Loading Md2Magic…</div>
      ) : null}
      <iframe
        key={attempt}
        ref={frame}
        src={MD2MAGIC_VIEW_URL}
        title={`${title.trim() || 'Untitled'} in Md2Magic`}
        // It may not lead this window somewhere else.
        sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-downloads"
        allow="autoplay; fullscreen; clipboard-write"
        referrerPolicy="no-referrer"
        className="block size-full border-0"
      />
    </div>
  );
}
