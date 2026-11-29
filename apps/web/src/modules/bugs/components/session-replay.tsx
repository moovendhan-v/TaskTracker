import { lazy, Suspense } from 'react';

const Player = lazy(() => import('./session-replay-player'));

/** A session replay attachment, played in place (the rrweb player loads only when needed). */
export function SessionReplay({ url, fileName }: { url: string; fileName: string }) {
  return (
    <section aria-label="Session replay" className="grid gap-2">
      <h3 className="text-sm font-semibold">Session replay</h3>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading the player…</p>}>
        <Player url={url} fileName={fileName} />
      </Suspense>
    </section>
  );
}
