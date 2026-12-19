import type { ExtensionSessionResponse } from '@taskflow/shared-types';
import { ext } from './browser.js';
import { getConnection } from './config.js';
import { h } from './dom.js';
import type { CaptionLine } from './inject/meeting.js';
import { captionSelectors } from './meeting-sites.js';

const prefix = 'meeting-draft/';
interface Draft {
  key: string;
  tabId: number;
  workspaceId: string;
  email: string;
  spaceId: string;
  server: string;
  expiresAt: string;
  updated: number;
  lines: CaptionLine[];
}

export async function startDraft(tabId: number, session: ExtensionSessionResponse, spaceId: string, existing?: string) {
  const connection = await getConnection();
  if (!connection) throw new Error('Reconnect to TaskFlow to record captions.');
  const key = existing || prefix + crypto.randomUUID();
  const old = (await ext.storage.session.get(key))[key] as Draft | undefined;
  if (existing && !old) throw new Error('Reopen the meeting tab to start a new draft.');
  if (
    old &&
    (old.tabId !== tabId ||
      old.spaceId !== spaceId ||
      old.server !== connection.server ||
      old.expiresAt !== connection.expiresAt ||
      old.email !== session.user.email ||
      old.workspaceId !== session.workspace.id)
  ) {
    throw new Error('Reopen the meeting tab to record with this connection.');
  }
  const draft: Draft = {
    key,
    tabId,
    workspaceId: session.workspace.id,
    email: session.user.email,
    spaceId,
    server: connection.server,
    expiresAt: connection.expiresAt,
    updated: Date.now(),
    lines: old?.lines ?? [],
  };
  await ext.storage.session.set({ [key]: draft });
  return key;
}

export async function checkpoint(key: string, lines: CaptionLine[], sender: { url?: string; tab?: { id?: number } }) {
  if (!key.startsWith(prefix) || !sender.url || !captionSelectors(new URL(sender.url).hostname)) throw new Error('Invalid caption source');
  const old = (await ext.storage.session.get(key))[key] as Draft | undefined;
  if (!old || old.tabId !== sender.tab?.id) throw new Error('Draft unavailable');
  await ext.storage.session.set({ [key]: { ...old, lines, updated: Date.now() } });
}

export async function availableDrafts(session: ExtensionSessionResponse) {
  const connection = await getConnection();
  if (!connection) return [];
  return Object.entries(await ext.storage.session.get(null))
    .filter(([key]) => key.startsWith(prefix))
    .map(([, value]) => value as Draft)
    .filter(
      (d) =>
        d.server === connection.server &&
        d.expiresAt === connection.expiresAt &&
        d.workspaceId === session.workspace.id &&
        d.email === session.user.email &&
        d.lines.length &&
        session.projects.some((p) => p.id === d.spaceId),
    )
    .sort((a, b) => b.updated - a.updated);
}

export async function recoveryCard(session: ExtensionSessionResponse, currentKey?: string) {
  const drafts = (await availableDrafts(session)).filter((d) => d.key !== currentKey);
  if (!drafts.length) return null;
  const card = h('section', { class: 'card stack meeting-recovery' }, h('h2', {}, 'Recover meeting notes'));
  for (const draft of drafts) {
    const space = session.projects.find((p) => p.id === draft.spaceId)!;
    const message = h('p', { role: 'status', class: 'small muted' });
    const row = h(
      'div',
      { class: 'stack' },
      h('strong', {}, space.name),
      h('p', { class: 'small muted' }, new Date(draft.updated).toLocaleString() + ' · ' + draft.lines.length + ' captions'),
      h(
        'div',
        { class: 'row' },
        h(
          'button',
          {
            class: 'primary',
            onclick: async (event: Event) => {
              const button = event.currentTarget as HTMLButtonElement;
              button.disabled = true;
              try {
                const result = await ext.runtime.sendMessage<{ ok: boolean; error?: string }>({ type: 'recoverMeeting', key: draft.key });
                message.textContent = result.ok ? 'Transcript opened in ' + space.name : (result.error ?? 'Could not open the transcript.');
              } catch {
                message.textContent = 'Could not open the transcript. Try again.';
              } finally {
                button.disabled = false;
              }
            },
          },
          'Resume review',
        ),
        h(
          'button',
          {
            onclick: async () => {
              const result = await ext.runtime.sendMessage<{ ok: boolean; error?: string }>({ type: 'discardMeeting', key: draft.key });
              if (!result.ok) {
                message.textContent = result.error ?? 'Could not discard draft';
                return;
              }
              row.remove();
              if (card.children.length === 1) card.remove();
            },
          },
          'Discard',
        ),
      ),
      message,
    );
    card.append(row);
  }
  return card;
}
