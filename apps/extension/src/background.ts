import { availableDrafts, checkpoint } from './meeting-drafts.js';
import type { CaptionLine } from './inject/meeting.js';
import { formatTranscript } from './meeting-sites.js';
import type { CaptionState } from './inject/meeting.js';
import { browserName, ext, type Tab } from './browser.js';
import { clearPending, getConnection, getPending, normalizeServer, PENDING_TTL_MS, saveConnection, savePending } from './config.js';
import { api, NotConnectedError } from './api.js';
import { fromBase64, type CaptureRead, type PanelCall, type PanelReply } from './panel-bridge.js';
import { challengeFor, createVerifier } from './pkce.js';
import type { PanelRequest } from './inject/panel.js';

const FINISH_ALARM = 'finish-connect';
const ALWAYS_ID = 'taskflow-always-capture';

export type BackgroundMessage =
  | {type:'recoverMeeting' | 'discardMeeting'; key:string}
  | {type:'checkpointMeeting'; key:string; lines:CaptionLine[]}
  | { type: 'connect'; server: string }
  | { type: 'finishConnect' }
  | { type: 'startCapture'; tabId: number }
  | { type: 'togglePanel'; tabId: number }
  | { type: 'setAlwaysCapture'; on: boolean }
  | { type: 'alwaysCaptureState' }
  | { type: 'panelCall'; tabId: number; call: PanelCall };

/** Swaps the verifier for the token once the person allowed the connection in TaskFlow. */
async function finishConnect(): Promise<'connected' | 'pending' | 'none'> {
  const pending = await getPending();
  if (!pending) {
    await ext.alarms.clear(FINISH_ALARM);
    return 'none';
  }
  const result = await api.exchange(pending.server, pending.verifier).catch(() => ({ status: 'pending' as const }));
  if (result.status !== 'connected') {
    if (Date.now() - pending.startedAt > PENDING_TTL_MS) await clearPending();
    return 'pending';
  }
  await saveConnection({ server: pending.server, token: result.token, expiresAt: result.expiresAt });
  await clearPending();
  await ext.alarms.clear(FINISH_ALARM);
  return 'connected';
}

async function connect(input: string): Promise<void> {
  const server = normalizeServer(input);
  if (!server) throw new Error('Enter your TaskFlow address, starting with https://');
  const verifier = createVerifier();
  await savePending({ server, verifier, startedAt: Date.now() });
  const name = `TaskFlow extension (${browserName()})`;
  await ext.tabs.create({ url: `${server}/extension/connect?challenge=${await challengeFor(verifier)}&name=${encodeURIComponent(name)}` });
  // The approval happens in that tab; check now and then until it does (the popup also checks while open).
  await ext.alarms.create(FINISH_ALARM, { periodInMinutes: 0.5 });
}

async function startCapture(tabId: number): Promise<void> {
  await ext.scripting.executeScript({ target: { tabId }, world: 'MAIN', files: ['inject/recorder.js'] });
  await ext.action.setBadgeBackgroundColor({ color: '#e5484d', tabId });
  await ext.action.setBadgeText({ text: 'REC', tabId });
}

/** Always-on capture: the recorder starts with every page, before its own scripts. Needs access to all sites, asked for in the popup. */
async function setAlwaysCapture(on: boolean): Promise<void> {
  // Firefox's panel can't ask for access itself: say where to grant it.
  if (on && !(await ext.permissions.contains({ origins: ['http://*/*', 'https://*/*'] }))) {
    throw new Error(`Allow TaskFlow to access all websites first: ${browserName() === 'Firefox' ? 'about:addons → TaskFlow bug reporter → Permissions' : 'the extension’s site access settings'}, then turn this on again.`);
  }
  const registered = await ext.scripting.getRegisteredContentScripts({ ids: [ALWAYS_ID] });
  if (registered.length) await ext.scripting.unregisterContentScripts({ ids: [ALWAYS_ID] });
  if (on) await ext.scripting.registerContentScripts([{ id: ALWAYS_ID, matches: ['http://*/*', 'https://*/*'], js: ['inject/recorder.js'], runAt: 'document_start', world: 'MAIN', persistAcrossSessions: true }]);
}

const capturable = (url: string | undefined) => /^https?:/.test(url ?? '');

/** Opens or closes the reporter's side panel on a tab (and starts capturing there, in memory). */
async function togglePanel(tabId: number): Promise<void> {
  await ext.scripting.executeScript({ target: { tabId }, files: ['inject/panel.js'] });
  await ext.tabs.sendMessage(tabId, { type: 'panel:toggle', tabId } satisfies PanelRequest);
}

/**
 * The toolbar button: connected, it toggles the side panel on the page; not connected (or on a
 * page that can't be captured, like the new tab page), it opens the popup instead.
 */
async function syncPopup(): Promise<void> {
  await ext.action.setPopup({ popup: (await getConnection()) ? '' : 'popup.html' });
}

async function onAction(tab: Tab): Promise<void> {
  if (tab.id === undefined) return;
  if (!capturable(tab.url) || !(await getConnection())) {
    await ext.action.setPopup({ tabId: tab.id, popup: 'popup.html' });
    await ext.action.openPopup?.().catch(() => undefined);
    return;
  }
  await togglePanel(tab.id).catch(async () => {
    await ext.action.setPopup({ tabId: tab.id!, popup: 'popup.html' });
    await ext.action.openPopup?.().catch(() => undefined);
  });
}

/** What the recorder on the page captured (read in the page; nothing is sent anywhere by this). */
async function readCapture(tabId: number, full: boolean): Promise<CaptureRead> {
  const [result] = await ext.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    args: [full],
    func: ((wantAll: boolean) => {
      const holder = window as unknown as { __taskflowCapture?: { snapshot(): { console?: { level: string }[]; network?: { status: number; error?: string | null }[]; actions?: unknown[] } }; __taskflowReplay?: { snapshot(): unknown[] } };
      const snapshot = holder.__taskflowCapture?.snapshot() ?? null;
      const failed = (entry: { status: number; error?: string | null }) => entry.status === 0 || entry.status >= 400 || Boolean(entry.error);
      const counts = {
        console: snapshot?.console?.length ?? 0,
        errors: snapshot?.console?.filter((entry) => entry.level === 'error').length ?? 0,
        network: snapshot?.network?.length ?? 0,
        failed: snapshot?.network?.filter(failed).length ?? 0,
        actions: snapshot?.actions?.length ?? 0,
      };
      return { counts, capture: wantAll ? snapshot : null, replay: wantAll ? (holder.__taskflowReplay?.snapshot() ?? null) : null };
    }) as (...args: never[]) => unknown,
  });
  const value = result?.result as CaptureRead | null | undefined;
  return value ?? { counts: { console: 0, errors: 0, network: 0, failed: 0, actions: 0 }, capture: null, replay: null };
}

/** The visible page, with the panel stepped aside for the capture. */
async function screenshot(tabId: number): Promise<string> {
  const tab = await ext.tabs.get(tabId);
  await ext.tabs.sendMessage(tabId, { type: 'panel:hide' } satisfies PanelRequest);
  try {
    return await ext.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
  } finally {
    await ext.tabs.sendMessage(tabId, { type: 'panel:show' } satisfies PanelRequest);
  }
}

async function openTranscript(server:string, workspaceId:string, spaceId:string, transcript:string) {
        const url = server + '/w/' + workspaceId + '/p/' + spaceId + '/meeting-minutes';
        const tab = await ext.tabs.create({ url });
        if (!tab.id) throw new Error('Could not open review');
        for (let attempt = 0; attempt < 30; attempt++) {
          await new Promise(resolve => setTimeout(resolve, 500));
          const [delivery] = await ext.scripting.executeScript({
            target: { tabId: tab.id }, args: [url, transcript],
            func: ((expected: string, transcript: string) => {
              if (location.origin + location.pathname !== expected || !document.querySelector('[data-meeting-review]')) return false;
              return !window.dispatchEvent(new CustomEvent('taskflow:captions', { detail: transcript, cancelable: true }));
            }) as (...args: never[]) => boolean,
          }).catch(() => []);
          if (delivery?.result) return {ok:true};
        }
        throw new Error('Open your TaskFlow workspace and retry');
}

let pendingCheckpoint = Promise.resolve();
/** Does what the side panel asks, for the tab it's shown on (see panel-bridge.ts). */
async function panelCall(tabId: number, call: PanelCall): Promise<unknown> {
  switch (call.name) {
    case 'reviewMeeting': {
        const connection = await getConnection();
        if (!connection) throw new NotConnectedError();
        const session = await api.session();
        if (!session.projects.some(space => space.id === call.spaceId)) throw new Error('Choose an accessible space.');
        const capture = await ext.tabs.sendMessage<CaptionState>(tabId,{type:'panel:captions',command:'read'});
        if (capture.recording || !capture.lines.length) throw new Error('Stop recording first.');
        const transcript = formatTranscript(capture.lines);
        return openTranscript(connection.server,session.workspace.id,call.spaceId,transcript);
      }
    case 'relay':
      return ext.tabs.sendMessage(tabId, call.request);
    case 'screenshot':
      return screenshot(tabId);
    case 'readCapture':
      return readCapture(tabId, call.full);
    case 'session':
      return api.session();
    case 'similar':
      return api.similar(call.spaceId, call.title);
    case 'report':
      return api.report(call.input);
    case 'upload':
      return api.upload(call.taskId, fromBase64(call.base64, call.mimeType), call.fileName);
    case 'fixContext':
      return api.fixContext(call.taskId);
    case 'comment':
      return api.comment(call.taskId, call.body);
    case 'disconnect':
      return api.disconnect();
    case 'open':
      // Only TaskFlow links: the panel opens its own reports and TaskFlow itself.
      {
        const server = (await getConnection())?.server;
        if (!server || (call.url !== server && !call.url.startsWith(`${server}/`))) throw new Error('Not a TaskFlow link');
        await ext.tabs.create({ url: call.url });
        return undefined;
      }
  }
}

ext.runtime.onMessage.addListener((message, sender, respond) => {
  const typed = message as BackgroundMessage | { type: 'panelStopRecording' };
  // For the panel itself (sent by the page's content script when the toolbar button is pressed mid-recording).
  if (typed?.type === 'panelStopRecording') return false;
  if (typed?.type === 'panelCall') {
    // Only from the extension's own panel page, for the tab it's shown on.
    const from = sender as { url?: string; tab?: Tab };
    if (!from.url?.startsWith(ext.runtime.getURL('panel.html')) || (from.tab?.id !== undefined && from.tab.id !== typed.tabId)) {
      respond({ ok: false, error: 'Not allowed' } satisfies PanelReply);
      return false;
    }
    panelCall(typed.tabId, typed.call).then(
      (value) => respond({ ok: true, value: value ?? null } satisfies PanelReply),
      (error: unknown) => respond({ ok: false, error: error instanceof Error ? error.message : String(error), notConnected: error instanceof NotConnectedError } satisfies PanelReply),
    );
    return true;
  }
  const run = async () => {
    switch (typed.type) {
      case 'checkpointMeeting': {
        const write = pendingCheckpoint.then(() => checkpoint(typed.key,typed.lines,sender as {url?:string;tab?:Tab}));
        pendingCheckpoint = write.catch(() => undefined);
        await write;
        return {ok:true};
      }
      case 'discardMeeting':
      case 'recoverMeeting': {
        const url=(sender as {url?:string}).url?.split('?')[0];
        if (url !== ext.runtime.getURL('panel.html') && url !== ext.runtime.getURL('popup.html')) throw new Error('Not allowed');
        const draft=(await availableDrafts(await api.session())).find(d=>d.key===typed.key);
        if (!draft) throw new Error('Draft unavailable in this workspace.');
        if (typed.type === 'discardMeeting') {
          const remove=pendingCheckpoint.then(()=>ext.storage.session.remove(draft.key));
          pendingCheckpoint=remove.catch(()=>undefined);
          await remove;
          return {ok:true};
        }
        return openTranscript(draft.server,draft.workspaceId,draft.spaceId,formatTranscript(draft.lines));
      }
      case 'connect':
        await connect(typed.server);
        return { ok: true };
      case 'finishConnect':
        return { ok: true, status: await finishConnect() };
      case 'startCapture':
        await startCapture(typed.tabId);
        return { ok: true };
      case 'togglePanel':
        await togglePanel(typed.tabId);
        return { ok: true };
      case 'setAlwaysCapture':
        await setAlwaysCapture(typed.on);
        return { ok: true };
      case 'alwaysCaptureState':
        return { ok: true, on: (await ext.scripting.getRegisteredContentScripts({ ids: [ALWAYS_ID] })).length > 0 };
      default:
        return { ok: false, error: 'Unknown request' };
    }
  };
  run().then(respond, (error: unknown) => respond({ ok: false, error: error instanceof Error ? error.message : String(error) }));
  return true;
});

ext.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === FINISH_ALARM) void finishConnect();
});

ext.action.onClicked.addListener((tab) => void onAction(tab));
ext.runtime.onInstalled.addListener(() => void syncPopup());
ext.runtime.onStartup.addListener(() => void syncPopup());
ext.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && 'connection' in changes) void syncPopup();
});
void syncPopup();
