import { DatabaseIcon, Maximize2Icon, PresentationIcon, WebhookIcon, WorkflowIcon, XIcon, type LucideIcon } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { useMd2MagicSites } from '../hooks/use-md2magic-sites';
import { DRAWING_LABELS, drawing, type DrawingApp } from '../lib/md2magic-blocks';
import { DrawnBlock } from './arch-diagram';
import { Md2MagicFrame, type FrameMessage } from './md2magic-frame';

export const DRAWING_ICONS: Record<DrawingApp, LucideIcon> = { arch: WorkflowIcon, slides: PresentationIcon, db: DatabaseIcon, api: WebhookIcon };

const FIRST_HEIGHT = 260;
const MOST_HEIGHT = 20_000;
/** An app that has started, but never says that it is on the screen, is shown after this time. */
const UNSAID = 4000;

interface Md2MagicBlockProps {
  app: DrawingApp;
  code: string;
  /** Shown instead where Md2Magic is turned off. */
  otherwise: ReactNode;
}

/** A database, an API, slides or an md2arch diagram inside a page, drawn by the Md2Magic app it belongs to. */
export function Md2MagicBlock({ app, code, otherwise }: Md2MagicBlockProps) {
  const sites = useMd2MagicSites();
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [height, setHeight] = useState<number>();
  const [lost, setLost] = useState(false);
  const [large, setLarge] = useState<{ index?: number }>();
  const on = sites !== null;
  // A long page only loads what is nearly in sight, also where it scrolls inside the window.
  useEffect(() => {
    if (!on || !box.current) return;
    const watch = new IntersectionObserver((seen) => seen.at(-1)?.isIntersecting && setNear(true), { rootMargin: '600px', scrollMargin: '600px' });
    watch.observe(box.current);
    return () => watch.disconnect();
  }, [on]);
  if (!on) return otherwise;

  const label = DRAWING_LABELS[app];
  const Icon = DRAWING_ICONS[app];
  return (
    <div ref={box} className="not-prose group/drawing relative overflow-hidden rounded-xl border bg-card/40">
      {lost ? (
        <div className="grid gap-3 p-5">
          <div role="status" className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
            <span>This can't be drawn right now, so here is its text.</span>
            <Button variant="outline" size="sm" onClick={() => setLost(false)}>Try again</Button>
          </div>
          {otherwise}
        </div>
      ) : (
        <>
          <div style={{ minHeight: height ?? FIRST_HEIGHT }}>
            {near && sites ? (
              <Md2MagicFrame
                src={`${sites[app]}/embed`}
                title={label}
                message={drawing(app, code)}
                onMessage={(message) => {
                  if (message.type === 'md2magic:size' && typeof message.height === 'number' && message.height > 0) setHeight(Math.min(MOST_HEIGHT, message.height));
                  else if (message.type === 'md2magic:open') setLarge({ index: typeof message.index === 'number' ? message.index : undefined });
                }}
                onLost={() => setLost(true)}
                style={{ height: height ?? FIRST_HEIGHT }}
                className={cn('block w-full border-0 transition-opacity duration-300', !height && 'opacity-0')}
              />
            ) : null}
          </div>
          {!height ? (
            <div role="status" className="absolute inset-0 grid place-items-center">
              <span className="sr-only">Loading {label}</span>
              <Icon aria-hidden className="size-7 animate-pulse text-muted-foreground motion-reduce:animate-none" />
            </div>
          ) : (
            <Button variant="outline" size="sm" className="absolute top-2 right-2 h-7 gap-1.5 bg-background/90 px-2 text-xs opacity-0 transition-opacity group-hover/drawing:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100" onClick={() => setLarge({})}>
              <Maximize2Icon className="size-3" /> {app === 'db' || app === 'api' ? 'Open' : 'Present'}
            </Button>
          )}
        </>
      )}
      {large && sites ? <LargeDrawing origin={sites[app]} app={app} code={code} index={large.index} onClose={() => setLarge(undefined)} /> : null}
    </div>
  );
}

/** All of a drawing over the whole window: slides and diagrams step by step, a database or an API with its pages. */
function LargeDrawing({ origin, app, code, index, onClose }: { origin: string; app: DrawingApp; code: string; index?: number; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'started' | 'shown' | 'lost'>('loading');
  useEffect(() => {
    if (state === 'started') {
      const timer = setTimeout(() => setState('shown'), UNSAID);
      return () => clearTimeout(timer);
    }
    // From here on the keys belong to the app.
    if (state === 'shown') box.current?.querySelector('iframe')?.focus();
  }, [state]);
  const hear = (message: FrameMessage, answer: (message: FrameMessage) => void) => {
    if (message.type === 'md2magic:shown') setState('shown');
    else if (message.type === 'md2magic:close') onClose();
    else if (message.type === 'md2db:ask' || message.type === 'md2api:ask') {
      // It asks for the file and its versions. Here is only this block.
      const reply = { type: message.type.replace('ask', 'answer'), id: message.id };
      if (message.what === 'text' && typeof message.path !== 'string') answer({ ...reply, value: code });
      else if (message.what === 'versions') answer({ ...reply, value: [] });
      else answer({ ...reply, error: 'Only the text of this block is here.' });
    }
  };
  return (
    <DialogPrimitive.Root open onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          ref={box}
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            // Not the frame: one that is focused while it is still empty never gets the keys.
            event.preventDefault();
            box.current?.focus();
          }}
          className="fixed inset-0 z-50 bg-background outline-none"
        >
          <DialogPrimitive.Title className="sr-only">{DRAWING_LABELS[app]}</DialogPrimitive.Title>
          {state !== 'lost' ? (
            <Md2MagicFrame src={`${origin}/embed`} title={`${DRAWING_LABELS[app]}, large`} message={drawing(app, code, { index })} onReady={() => setState((now) => (now === 'loading' ? 'started' : now))} onMessage={hear} onLost={() => setState('lost')} className="block size-full border-0" />
          ) : null}
          {state !== 'shown' ? (
            <div className="absolute inset-0 grid place-items-center bg-background text-sm text-muted-foreground">
              <p role="status">{state === 'lost' ? `${new URL(origin).host} can't be reached right now.` : 'Loading…'}</p>
              <DialogPrimitive.Close asChild>
                <Button variant="ghost" size="sm" className="absolute top-3 right-3"><XIcon /> Close</Button>
              </DialogPrimitive.Close>
            </div>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** The same as a block of the visual editor, with its text a click away. */
export function Md2MagicEditorBlock({ canEdit, onChange, ...block }: Md2MagicBlockProps & { canEdit: boolean; onChange: (code: string) => void }) {
  if (useMd2MagicSites() === null) return block.otherwise;
  const label = DRAWING_LABELS[block.app];
  return (
    <DrawnBlock
      icon={DRAWING_ICONS[block.app]}
      label={label}
      editLabel="Edit text"
      canEdit={canEdit}
      editor={
        <>
          <textarea
            aria-label={`${label} as text`}
            value={block.code}
            onChange={(event) => onChange(event.target.value)}
            rows={Math.min(24, Math.max(6, block.code.split('\n').length + 1))}
            spellCheck={false}
            className="w-full resize-y rounded-xl border bg-card/60 p-4 font-mono text-xs leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <Md2MagicBlock {...block} />
        </>
      }
    >
      <Md2MagicBlock {...block} />
    </DrawnBlock>
  );
}
