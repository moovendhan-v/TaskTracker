import { CaptureRecorder, ReplayRecorder } from '@taskflow/bug-capture';

/**
 * Runs in the page (MAIN world) once the reporter starts capturing on a tab: records console,
 * errors, requests and clicks (redacted), and a session replay (rrweb, inputs masked), in memory.
 * The extension reads a snapshot when a report is filed; nothing is sent anywhere by this script.
 */
const holder = window as unknown as { __taskflowCapture?: CaptureRecorder; __taskflowReplay?: ReplayRecorder };
if (!holder.__taskflowCapture) holder.__taskflowCapture = new CaptureRecorder({ bodies: 'failed' }).start();
// Smaller than in the app: the draft waits in the extension's session storage (about 10 MB).
if (!holder.__taskflowReplay) holder.__taskflowReplay = new ReplayRecorder({ maxBytes: 3_500_000 }).start();
