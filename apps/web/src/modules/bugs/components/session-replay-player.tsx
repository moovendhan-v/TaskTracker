import { Replayer, type eventWithTime } from 'rrweb';
import 'rrweb/dist/style.css';
import { PauseIcon, PlayIcon, RotateCcwIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';

const SPEEDS = [1, 2, 4, 8] as const;
const clock = (ms: number) => {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

/**
 * Plays a session replay (rrweb events) inside rrweb's sandboxed iframe: the recorded page is
 * rebuilt as static DOM, scripts never run (sandbox without allow-scripts), and nothing loads from
 * the recorded site that TaskFlow's CSP doesn't allow. Scaled to fit the panel.
 */
export default function SessionReplayPlayer({ url, fileName }: { url: string; fileName: string }) {
  const stage = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const replayer = useRef<Replayer | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [total, setTotal] = useState(0);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [skipInactive, setSkipInactive] = useState(true);
  const [size, setSize] = useState({ width: 1280, height: 720, scale: 0.5 });

  useEffect(() => {
    let cancelled = false;
    let raf = 0;
    void (async () => {
      try {
        const response = await fetch(url, { credentials: 'same-origin' });
        if (!response.ok) throw new Error(String(response.status));
        const events = (await response.json()) as eventWithTime[];
        if (cancelled || !frame.current || !Array.isArray(events) || events.length < 2) throw new Error('empty');
        const player = new Replayer(events, { root: frame.current, skipInactive: true, mouseTail: { strokeStyle: '#ea580c', lineWidth: 2 }, showWarning: false, UNSAFE_replayCanvas: false, triggerFocus: false });
        replayer.current = player;
        const fit = (width: number, height: number) => {
          const available = stage.current?.clientWidth ?? 800;
          setSize({ width, height, scale: Math.min(1, available / width) });
        };
        player.on('resize', (dimension) => {
          const { width, height } = dimension as { width: number; height: number };
          fit(width, height);
        });
        player.on('finish', () => setPlaying(false));
        setTotal(player.getMetaData().totalTime);
        const tick = () => {
          setTime(player.getCurrentTime());
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        // Show the first full page right away (the recording starts with metadata a moment before it).
        const first = events.find((event) => event.type === 2);
        const start = first ? Math.max(0, first.timestamp - events[0]!.timestamp + 1) : 0;
        // The first page is rebuilt asynchronously: play up to it, and pause once it's on screen.
        let shown = false;
        player.on('fullsnapshot-rebuilded', () => {
          if (shown) return;
          shown = true;
          player.pause();
        });
        // Once the replay frame is set up (the next tasks), not in the same turn as creating it.
        window.setTimeout(() => {
          if (!cancelled) player.play(start);
        }, 50);
        setTime(start);
        setState('ready');
      } catch {
        if (!cancelled) setState('error');
      }
    })();
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      replayer.current?.destroy();
      replayer.current = null;
    };
  }, [url]);

  const play = () => {
    const player = replayer.current;
    if (!player) return;
    if (playing) {
      player.pause();
      setPlaying(false);
    } else {
      player.play(time >= total ? 0 : time);
      setPlaying(true);
    }
  };
  const seek = (to: number) => {
    const player = replayer.current;
    if (!player) return;
    if (playing) player.play(to);
    else player.pause(to);
    setTime(to);
  };

  return (
    <div className="grid gap-2" data-testid="session-replay">
      <div ref={stage} className="relative overflow-hidden rounded-lg border bg-muted" style={{ height: size.height * size.scale }}>
        <div ref={frame} className="replay-stage origin-top-left" style={{ width: size.width, height: size.height, transform: `scale(${size.scale})` }} aria-label={`Session replay ${fileName}`} />
        {state !== 'ready' ? (
          <div className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">{state === 'loading' ? 'Loading the replay…' : 'This replay can’t be played.'}</div>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Button size="sm" variant="outline" onClick={play} disabled={state !== 'ready'} aria-label={playing ? 'Pause replay' : 'Play replay'}>
          {playing ? <PauseIcon className="size-4" /> : <PlayIcon className="size-4" />}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => seek(0)} disabled={state !== 'ready'} aria-label="Restart replay">
          <RotateCcwIcon className="size-4" />
        </Button>
        <input
          type="range"
          aria-label="Replay position"
          min={0}
          max={Math.max(total, 1)}
          value={Math.min(time, total)}
          onChange={(event) => seek(Number(event.target.value))}
          className="min-w-32 flex-1 accent-primary"
          disabled={state !== 'ready'}
        />
        <span className="font-mono text-muted-foreground tabular-nums">
          {clock(time)} / {clock(total)}
        </span>
        {SPEEDS.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={speed === value}
            onClick={() => {
              setSpeed(value);
              replayer.current?.setConfig({ speed: value });
            }}
            className={cn('rounded px-1.5 py-0.5', speed === value ? 'bg-primary/15 font-semibold text-primary' : 'text-muted-foreground hover:bg-muted')}
          >
            {value}×
          </button>
        ))}
        <label className="flex items-center gap-1 text-muted-foreground">
          <input
            type="checkbox"
            checked={skipInactive}
            onChange={(event) => {
              setSkipInactive(event.target.checked);
              replayer.current?.setConfig({ skipInactive: event.target.checked });
            }}
          />
          Skip idle time
        </label>
      </div>
    </div>
  );
}
