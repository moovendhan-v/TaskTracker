import type { ReplayEvent } from '@taskflow/bug-capture';
import type { BugCaptureInput, BugResponse, ExtensionSessionResponse, ReportBugRequest, SimilarBugResponse, TaskUploadResult } from '@taskflow/shared-types';
import { ext } from './browser.js';
import type { PanelRequest } from './inject/panel.js';

/**
 * How the side panel gets things done: through the background, never on its own. The panel is an
 * extension page in a frame on someone else's page, and there Firefox gives it no tabs or scripting
 * API, and its requests to TaskFlow count as the page's (an https page can't reach http://localhost,
 * and the page's CSP applies). The background has every API in both browsers and its own origin.
 * Messages carry JSON only (Chrome), so files travel as base64.
 */
export type PanelCall =
  | { name: 'relay'; request: PanelRequest }
  | { name: 'screenshot' }
  | { name: 'readCapture'; full: boolean }
  | { name: 'session' }
  | { name: 'reviewMeeting'; spaceId: string }
  | { name: 'similar'; spaceId: string; title: string }
  | { name: 'report'; input: Omit<ReportBugRequest, 'capture'> & { captureJson: string | null } }
  | { name: 'upload'; taskId: string; fileName: string; mimeType: string; base64: string }
  | { name: 'fixContext'; taskId: string }
  | { name: 'comment'; taskId: string; body: string }
  | { name: 'disconnect' }
  | { name: 'open'; url: string };

export interface CaptureCounts {
  console: number;
  errors: number;
  network: number;
  failed: number;
  actions: number;
}

export interface CaptureRead {
  counts: CaptureCounts;
  capture: BugCaptureInput | null;
  replay: ReplayEvent[] | null;
}

export type PanelReply = { ok: true; value: unknown } | { ok: false; error: string; notConnected?: boolean };

export class BridgeNotConnectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotConnectedError';
  }
}

async function call<T>(tabId: number, body: PanelCall): Promise<T> {
  const reply = (await ext.runtime.sendMessage({ type: 'panelCall', tabId, call: body })) as PanelReply | undefined;
  if (!reply) throw new Error('The extension didn’t answer. Reload the page and open the reporter again.');
  if (!reply.ok) throw reply.notConnected ? new BridgeNotConnectedError(reply.error) : new Error(reply.error);
  return reply.value as T;
}

async function toBase64(file: Blob): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file'));
    reader.readAsDataURL(file);
  });
  return dataUrl.slice(dataUrl.indexOf(',') + 1);
}

/** The panel's view of the extension: everything goes through the background. */
export function panelBridge(tabId: number) {
  return {
    tab: <T>(request: PanelRequest) => call<T>(tabId, { name: 'relay', request }),
    screenshot: () => call<string>(tabId, { name: 'screenshot' }),
    readCapture: (full: boolean) => call<CaptureRead>(tabId, { name: 'readCapture', full }),
    reviewMeeting: (spaceId: string) => call<void>(tabId, { name:'reviewMeeting', spaceId }),
    session: () => call<ExtensionSessionResponse>(tabId, { name: 'session' }),
    similar: (spaceId: string, title: string) => call<SimilarBugResponse[]>(tabId, { name: 'similar', spaceId, title }),
    report: (input: Omit<ReportBugRequest, 'capture'> & { captureJson: string | null }) => call<BugResponse & { url: string }>(tabId, { name: 'report', input }),
    upload: async (taskId: string, file: Blob, fileName: string) => call<TaskUploadResult>(tabId, { name: 'upload', taskId, fileName, mimeType: file.type, base64: await toBase64(file) }),
    fixContext: (taskId: string) => call<string>(tabId, { name: 'fixContext', taskId }),
    comment: (taskId: string, body: string) => call<{ id: string }>(tabId, { name: 'comment', taskId, body }),
    disconnect: () => call<void>(tabId, { name: 'disconnect' }),
    open: (url: string) => call<void>(tabId, { name: 'open', url }),
  };
}

export function fromBase64(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type: mimeType });
}
