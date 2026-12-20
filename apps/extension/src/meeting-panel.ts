import { recoveryCard, startDraft } from './meeting-drafts.js';
import type { ExtensionSessionResponse } from '@taskflow/shared-types';
import { ext } from './browser.js';
import { h, render } from './dom.js';
import type { CaptionState, CaptionCommand } from './inject/meeting.js';
import { formatTranscript } from './meeting-sites.js';
import { panelBridge } from './panel-bridge.js';

export async function showMeetingPanel(
  root: HTMLElement,
  tabId: number,
  session: ExtensionSessionResponse,
  platform: string,
  reportBug: () => Promise<void>,
) {
  const bridge = panelBridge(tabId);
  const capture = (command: CaptionCommand, draftKey?: string) =>
    bridge.tab<CaptionState>({ type: 'panel:captions', command, ...(draftKey ? { draftKey } : {}) });
  const space = h('select', { id: 'meeting-space' }, ...session.projects.map((p) => h('option', { value: p.id }, p.name)));
  const spaceKey = 'meeting-space:' + session.workspace.id + ':' + tabId;
  const previousSpace = (await ext.storage.session.get(spaceKey))[spaceKey];
  if (typeof previousSpace === 'string' && session.projects.some((project) => project.id === previousSpace)) space.value = previousSpace;
  space.onchange = () => void ext.storage.session.set({ [spaceKey]: space.value });
  const status = h('span', { class: 'meeting-status' });
  const transcript = h('div', { class: 'caption-lines' });
  const lastCaption = h('p', { class: 'small muted' });
  const count = h('span', { class: 'tiny muted' });
  const record = h('button', { class: 'primary' });
  const review = h('button', { class: 'primary' }, 'Review in space');
  const download = h('button', {}, 'Download transcript');
  const error = h('p', { class: 'error small', role: 'alert' });
  const bug = h('button', { class: 'ghost small' }, 'Report a bug');
  const close = h('button', { class: 'ghost', 'aria-label': 'Close panel', onclick: () => bridge.tab({ type: 'panel:close' }) }, '×');
  let state = await capture('status');
  let busy = false;
  function draw() {
    const age = state.lastCaptionAt ? Math.floor((Date.now() - Date.parse(state.lastCaptionAt)) / 1000) : 0;
    status.textContent = state.recording
      ? state.count && age < 30
        ? '● Capturing captions'
        : 'Waiting for captions'
      : state.count
        ? 'Stopped'
        : 'Ready';
    lastCaption.textContent = state.backupFailed
      ? 'Draft storage unavailable. Download your transcript before leaving.'
      : state.lastCaptionAt
        ? 'Last caption at ' + new Date(state.lastCaptionAt).toLocaleTimeString() + ' · ' + age + 's ago'
        : '';
    space.disabled = busy || !!state.draftKey;

    status.classList.toggle('active', state.recording);
    record.textContent = state.recording ? 'Stop recording' : state.count ? 'Resume recording' : 'Record captions';
    record.disabled = busy;
    bug.disabled = state.recording || busy;
    review.disabled = busy || state.recording || !state.count;
    download.disabled = busy || !state.count;
    count.textContent = state.count + (state.count === 1 ? ' caption' : ' captions');
    render(
      transcript,
      ...state.lines.map((line) =>
        h(
          'div',
          { class: 'caption-line' },
          h(
            'div',
            { class: 'caption-meta' },
            h('strong', {}, line.speaker),
            h('time', {}, new Date(line.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })),
          ),
          h('p', {}, line.text),
        ),
      ),
    );
    if (!state.count)
      render(transcript, h('p', { class: 'muted' }, state.recording ? 'Waiting for live captions…' : 'Speaker names and captions will appear here.'));
    transcript.scrollTop = transcript.scrollHeight;
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    busy = true;
    error.textContent = '';
    draw();
    try {
      await fn();
    } catch (e) {
      error.textContent = e instanceof Error ? e.message : 'Please try again.';
    } finally {
      busy = false;
      draw();
    }
  }
  record.onclick = () =>
    void run(async () => {
      state = state.recording ? await capture('stop') : await capture('start', await startDraft(tabId, session, space.value, state.draftKey));
    });
  review.onclick = () =>
    void run(async () => {
      await bridge.reviewMeeting(space.value);
    });
  download.onclick = () =>
    void run(async () => {
      const full = await capture('read');
      const url = URL.createObjectURL(new Blob([formatTranscript(full.lines)], { type: 'text/plain;charset=utf-8' }));
      h('a', { href: url, download: 'meeting-transcript.txt' }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    });
  render(
    root,
    h('header', { class: 'bar' }, h('span', { class: 'logo' }, 'T'), h('strong', {}, 'TaskFlow'), h('span', { class: 'grow' }), bug, close),
    h(
      'div',
      { class: 'body meeting-body' },
      h('div', { class: 'meeting-title' }, h('span', { class: 'muted small' }, platform), h('h1', {}, 'Meeting minutes')),
      await recoveryCard(session, state.draftKey),
      h('label', { class: 'field' }, 'Space', space),
      h('div', { class: 'meeting-controls' }, status, record),
      lastCaption,
      h(
        'p',
        { class: 'muted small' },
        'Enable live captions in the call. Drafts stay available in this browser session after the meeting tab closes.',
      ),
      h('section', { class: 'meeting-transcript' }, h('div', { class: 'caption-meta' }, h('h2', {}, 'Live transcript'), count), transcript),
      error,
    ),
    h('footer', { class: 'meeting-footer' }, download, review),
  );
  draw();
  async function refresh() {
    if (!state.recording || busy) return;
    try {
      const latest = await capture('status');
      if (!busy && state.recording) {
        state = latest;
        draw();
      }
    } catch {
      clearInterval(timer);
      error.textContent = 'Connection to the meeting tab was lost.';
    }
  }
  const timer = window.setInterval(() => void refresh(), 1000);
  bug.onclick = () => {
    clearInterval(timer);
    void reportBug().catch((e) => {
      error.textContent = e instanceof Error ? e.message : 'Could not open the reporter.';
    });
  };
}
