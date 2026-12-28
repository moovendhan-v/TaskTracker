import { ExternalLinkIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useMd2MagicCards } from '../hooks/use-md2magic-cards';
import { md2magicFile } from '../lib/md2magic-file';
import { Md2MagicFrame } from './md2magic-frame';

/** A doc in Md2Magic: its text, slides, diagrams and live tasks on one page, with a tour that reads it aloud. */
export function Md2MagicView({ title, content, origin }: { title: string; content: string; origin: string }) {
  const [attempt, setAttempt] = useState(0);
  const { file, embeds, mentions } = useMemo(() => md2magicFile(title, content), [title, content]);
  const { cards, open } = useMd2MagicCards(embeds, mentions);
  const [state, setState] = useState<'loading' | 'ready' | 'unreachable'>('loading');

  return (
    <div className="relative size-full">
      {state === 'unreachable' ? (
        <div role="alert" className="absolute inset-0 z-10 grid place-content-center justify-items-center gap-3 bg-background p-6 text-center">
          <p className="font-medium">Md2Magic can't be reached</p>
          <p className="max-w-sm text-sm text-muted-foreground">Your page is safe here. Check your connection, or whether something blocks {new URL(origin).host}.</p>
          <div className="flex gap-2">
            <Button onClick={() => { setState('loading'); setAttempt(attempt + 1); }}>Try again</Button>
            <Button variant="outline" asChild>
              <a href={origin} target="_blank" rel="noopener noreferrer">Open Md2Magic <ExternalLinkIcon /></a>
            </Button>
          </div>
        </div>
      ) : state === 'loading' ? (
        <div role="status" className="absolute inset-0 z-10 grid place-items-center bg-background text-sm text-muted-foreground">Loading Md2Magic…</div>
      ) : null}
      <Md2MagicFrame
        key={attempt}
        src={`${origin}/view`}
        title={`${title.trim() || 'Untitled'} in Md2Magic`}
        message={{ ...file, cards }}
        onMessage={(message) => message.type === 'md2magic:card' && open(message.id)}
        onReady={() => setState('ready')}
        onLost={() => setState('unreachable')}
        className="block size-full border-0"
      />
    </div>
  );
}
