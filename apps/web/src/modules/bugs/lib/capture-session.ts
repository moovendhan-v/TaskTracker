import { CaptureRecorder, ReplayRecorder } from '@taskflow/bug-capture';

/**
 * The app records its own console, errors, requests and clicks from the moment it loads, so a bug
 * report filed later carries what led up to it. Redacted as it records; kept in memory only, never
 * sent anywhere until the reporter files a report with diagnostics switched on.
 */
export const appRecorder = new CaptureRecorder({ bodies: 'failed' });

/** Session replay (rrweb): the last minute or so of the page, inputs masked, sent only with a report. */
export const appReplay = new ReplayRecorder();

export function startAppRecorder(): void {
  if (typeof window === 'undefined' || import.meta.env.MODE === 'test') return;
  appRecorder.start();
  appReplay.start();
}
