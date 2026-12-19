import { afterEach, expect, it, vi } from 'vitest';
import { captionSelectors, formatTranscript } from './meeting-sites.js';
import { meetingCapture } from './inject/meeting.js';

afterEach(() => vi.unstubAllGlobals());

it.each(['meet.google.com', 'teams.microsoft.com', 'app.zoom.us'])('retains the full caption and late speaker label on %s', host => {
  const site = captionSelectors(host)!;
  const caption = { textContent: 'I can' };
  const speaker = { textContent: '' };
  const row = { querySelector: (selector: string) => selector === site.text ? caption : speaker };
  const root = { body: {}, querySelectorAll: () => [row] } as unknown as Document;
  vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} });
  const capture = meetingCapture(host, root);
  expect(capture('start').lines[0]?.speaker).toBe('Unknown speaker');
  speaker.textContent = 'Jordan';
  caption.textContent += ' take this. ' + 'a'.repeat(24_000);
  const stopped = capture('stop');
  expect(stopped.count).toBe(1);
  const full = capture('read');
  expect(full.recording).toBe(false);
  expect(formatTranscript(full.lines)).toContain('Jordan: ' + caption.textContent);
});
