import { captionSelectors } from '../meeting-sites.js';

export type CaptionCommand = 'start' | 'stop' | 'status' | 'read';
export interface CaptionLine {
  speaker: string;
  text: string;
  at: string;
}
export interface CaptionState {
  recording: boolean;
  count: number;
  lines: CaptionLine[];
}

export function meetingCapture(host: string, root: Document) {
  const site = captionSelectors(host);
  const lines: CaptionLine[] = [];
  const seen = new WeakMap<Element, CaptionLine>();
  let observer: MutationObserver | undefined;
  function scan() {
    if (!site) return;
    for (const row of root.querySelectorAll(site.row)) {
      const text = row.querySelector(site.text)?.textContent?.trim();
      if (!text) continue;
      const speaker = row.querySelector(site.speaker)?.textContent?.trim() || 'Unknown speaker';
      const previous = seen.get(row);
      const sameSpeaker = previous && (previous.speaker === speaker || previous.speaker === 'Unknown speaker');
      if (previous && sameSpeaker && (previous.text.startsWith(text) || text.startsWith(previous.text))) {
        previous.text = text;
        previous.speaker = speaker;
      } else {
        const line = { speaker, text, at: new Date().toISOString() };
        lines.push(line);
        seen.set(row, line);
      }
    }
  }
  return (command: CaptionCommand): CaptionState => {
    if (!site) throw new Error('Open a supported meeting in this tab.');
    if (command === 'start' && !observer) {
      observer = new MutationObserver(scan);
      observer.observe(root.body, { subtree: true, childList: true, characterData: true });
      scan();
    }
    if (command === 'stop' && observer) {
      scan();
      observer.disconnect();
      observer = undefined;
    }
    return { recording: !!observer, count: lines.length, lines: command === 'read' ? lines : lines.slice(-8) };
  };
}
