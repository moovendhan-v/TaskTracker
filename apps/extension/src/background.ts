import { browserName, ext, type Tab } from './browser.js';
import { clearPending, getConnection, getPending, normalizeServer, PENDING_TTL_MS, saveConnection, savePending } from './config.js';
import { api } from './api.js';
import { challengeFor, createVerifier } from './pkce.js';
import type { PanelRequest } from './inject/panel.js';

const FINISH_ALARM = 'finish-connect';
const ALWAYS_ID = 'taskflow-always-capture';

export type BackgroundMessage =
  | { type: 'connect'; server: string }
  | { type: 'finishConnect' }
  | { type: 'startCapture'; tabId: number }
  | { type: 'togglePanel'; tabId: number }
  | { type: 'setAlwaysCapture'; on: boolean };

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

ext.runtime.onMessage.addListener((message, _sender, respond) => {
  const run = async () => {
    const typed = message as BackgroundMessage;
    switch (typed.type) {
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
