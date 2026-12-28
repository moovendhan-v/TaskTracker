import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { resolvedTheme } from '@/core/preferences/appearance';
import { usePreferences } from '@/core/preferences/use-preferences';

/** How long a page may take to load before we say that it can't be reached. */
const PATIENCE = 15_000;
/** Changes wait for a pause in typing, because everything is drawn again. */
const PAUSE = 500;

export type FrameMessage = { type: string } & Record<string, unknown>;

interface Md2MagicFrameProps {
  src: string;
  title: string;
  /** What it shows. Sent when the page is ready, and again after each change, with the theme. */
  message: FrameMessage;
  onReady?: () => void;
  /** Anything else that the page says; `answer` replies to it. */
  onMessage?: (message: FrameMessage, answer: (message: FrameMessage) => void) => void;
  /** The page has not loaded in time. */
  onLost: () => void;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * A page of Md2Magic, in a frame from its own address. The text is handed to that frame in the
 * browser, once it says that it is ready, and only to that address.
 */
export function Md2MagicFrame({ src, title, message, onReady, onMessage, onLost, className, style }: Md2MagicFrameProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const dark = resolvedTheme(usePreferences().theme) === 'dark';
  const { origin } = new URL(src);
  const text = JSON.stringify(message);
  const sent = useRef<{ text: string; dark: boolean }>(undefined);
  const post = (value: FrameMessage) => frame.current?.contentWindow?.postMessage(value, origin);
  const send = useEffectEvent(() => {
    sent.current = { text, dark };
    post({ ...message, dark });
  });

  const hear = useEffectEvent((event: MessageEvent<unknown>) => {
    if (event.origin !== origin || !event.source || event.source !== frame.current?.contentWindow) return;
    const data = event.data as Partial<FrameMessage> | null;
    if (typeof data?.type !== 'string') return;
    if (data.type !== 'md2magic:ready') return onMessage?.(data as FrameMessage, post);
    setReady(true);
    send();
    onReady?.();
  });
  useEffect(() => {
    const listener = (event: MessageEvent<unknown>) => hear(event);
    window.addEventListener('message', listener);
    return () => window.removeEventListener('message', listener);
  }, []);

  const lost = useEffectEvent(() => onLost());
  useEffect(() => {
    if (ready) return;
    const timer = setTimeout(() => lost(), PATIENCE);
    return () => clearTimeout(timer);
  }, [ready]);

  useEffect(() => {
    if (!ready || sent.current?.text === text) return;
    const timer = setTimeout(() => send(), PAUSE);
    return () => clearTimeout(timer);
  }, [ready, text]);
  useEffect(() => {
    if (ready && sent.current?.dark !== dark) send();
  }, [ready, dark]);

  return (
    <iframe
      ref={frame}
      src={src}
      title={title}
      // It may not lead this window somewhere else.
      sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads"
      allow="autoplay; fullscreen; clipboard-write"
      referrerPolicy="no-referrer"
      className={className}
      // Its own background shows through only when both sides have the same colour scheme.
      style={{ colorScheme: dark ? 'dark' : 'light', ...style }}
    />
  );
}
