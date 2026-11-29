import { record, type eventWithTime } from 'rrweb';

export type ReplayEvent = eventWithTime;

export interface ReplayOptions {
  /** Start a new full snapshot this often; the buffer keeps the last two segments (default 30 s). */
  segmentMs?: number;
  /** Most bytes (as JSON) a replay may take; older segments are dropped to fit (default 6 MB). */
  maxBytes?: number;
  /** Elements matching this are recorded as empty boxes (default: [data-private], [data-bug-capture-ignore]). */
  blockSelector?: string;
  /** Text inside elements matching this is replaced by asterisks (default: [data-mask]). */
  maskTextSelector?: string;
}

/** Replay files are named this way so the app recognises them among a report's attachments. */
export const REPLAY_FILE_SUFFIX = '.rrweb.json';

/**
 * Session replay (rrweb, MIT): records the page's DOM and its changes so a bug report can show
 * exactly what the reporter saw, like a video but tiny and inspectable. Privacy first: every
 * input is masked (passwords, but also names and emails typed in), elements marked
 * data-private / data-bug-capture-ignore are blocked out, text marked data-mask is masked,
 * canvases and media aren't recorded, and cross-origin frames aren't entered. Kept in memory as a
 * rolling window (the last one or two segments, each starting with a full snapshot) and only sent
 * with a report.
 */
export class ReplayRecorder {
  private segments: ReplayEvent[][] = [];
  private stopRecording: (() => void) | null = null;
  private readonly options: Required<ReplayOptions>;

  constructor(options: ReplayOptions = {}) {
    this.options = {
      segmentMs: options.segmentMs ?? 30_000,
      maxBytes: options.maxBytes ?? 6_000_000,
      blockSelector: options.blockSelector ?? '[data-private], [data-bug-capture-ignore]',
      maskTextSelector: options.maskTextSelector ?? '[data-mask]',
    };
  }

  get isRunning(): boolean {
    return this.stopRecording !== null;
  }

  start(): this {
    if (this.stopRecording || typeof window === 'undefined') return this;
    try {
      const stop = record({
        emit: (event, isCheckout) => this.add(event, Boolean(isCheckout)),
        checkoutEveryNms: this.options.segmentMs,
        maskAllInputs: true,
        maskInputOptions: { password: true, email: true, tel: true, text: true, textarea: true, search: true, number: true, select: false },
        blockSelector: this.options.blockSelector,
        maskTextSelector: this.options.maskTextSelector,
        recordCanvas: false,
        recordCrossOriginIframes: false,
        collectFonts: false,
        inlineImages: false,
        inlineStylesheet: true,
        slimDOMOptions: 'all',
        sampling: { mousemove: 50, scroll: 150, media: 800, input: 'last' },
      });
      this.stopRecording = stop ?? null;
    } catch {
      // A page rrweb can't record (an odd document, a strict sandbox): no replay, nothing else breaks.
      this.stopRecording = null;
    }
    return this;
  }

  stop(): void {
    this.stopRecording?.();
    this.stopRecording = null;
  }

  clear(): void {
    this.segments = [];
    if (this.stopRecording) record.takeFullSnapshot(true);
  }

  /** The recorded window, oldest first, starting at a full snapshot; empty when nothing was recorded. */
  snapshot(): ReplayEvent[] {
    const segments = [...this.segments];
    let events = segments.flat();
    // Over budget: drop whole older segments (each still starts with a full snapshot).
    while (segments.length > 1 && JSON.stringify(events).length > this.options.maxBytes) {
      segments.shift();
      events = segments.flat();
    }
    return JSON.stringify(events).length > this.options.maxBytes ? [] : events;
  }

  private add(event: ReplayEvent, checkout: boolean): void {
    if (checkout || !this.segments.length) {
      this.segments.push([]);
      // Keep the previous segment too, so a bug that happened just before a checkout is still there.
      if (this.segments.length > 2) this.segments.shift();
    }
    this.segments.at(-1)!.push(event);
  }
}

/** The replay as a file to attach to a report, or null when there is nothing worth sending. */
export function replayFile(events: readonly ReplayEvent[], stamp = new Date()): File | null {
  if (events.length < 2) return null;
  const name = `session-replay-${stamp.toISOString().slice(0, 19).replace(/[:T]/g, '-')}${REPLAY_FILE_SUFFIX}`;
  return new File([JSON.stringify(events)], name, { type: 'application/json' });
}

/** Whether an attachment is a session replay. */
export const isReplayFile = (fileName: string) => fileName.endsWith(REPLAY_FILE_SUFFIX);
