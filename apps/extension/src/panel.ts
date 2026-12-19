import { recoveryCard } from './meeting-drafts.js';
import { showMeetingPanel } from './meeting-panel.js';
import { captionSelectors } from './meeting-sites.js';
import {
  ANNOTATION_COLORS,
  canvasToPng,
  drawAnnotation,
  parseUserAgent,
  renderAnnotated,
  replayFile,
  startRecording,
  type Annotation,
  type AnnotationTool,
  type Point,
  type Recording,
  type ReplayEvent,
} from '@taskflow/bug-capture';
import {
  BUG_ENVIRONMENT_LABELS,
  BUG_ENVIRONMENTS,
  BUG_KIND_LABELS,
  BUG_KINDS,
  BUG_LIMITS,
  BUG_SEVERITIES,
  BUG_SEVERITY_LABELS,
  COMMENT_BODY_MAX,
  redactUrl,
  type ExtensionSessionResponse,
  type SimilarBugResponse,
} from '@taskflow/shared-types';
import type { BackgroundMessage } from './background.js';
import { ext } from './browser.js';
import { getConnection, type Connection } from './config.js';
import { h, render } from './dom.js';
import { icon, type IconName } from './icons.js';
import { BridgeNotConnectedError, panelBridge, type CaptureCounts } from './panel-bridge.js';
import type { Area, PageInfo, PanelMode, PanelRequest } from './inject/panel.js';
import type { PickedElement } from '@taskflow/bug-capture';

/**
 * The reporter's side panel, shown on the page being reported (an extension page in an iframe the
 * content script adds). Everything happens here: screenshots of the page or of an area, pointing
 * at the broken element, quoting selected text, recording the screen, the report itself, and the
 * brief for an AI assistant once it's filed. Console, network, clicks and a session replay are
 * captured on the page (in memory) from the moment the panel opens.
 */

const app = document.getElementById('app')!;
const tabId = Number(new URLSearchParams(location.search).get('tab'));
const LAST_PROJECT = 'lastProject';
const ALL_SITES = ['http://*/*', 'https://*/*'];
const TOOLS: [AnnotationTool, string][] = [
  ['arrow', '↗ Arrow'],
  ['rect', '▭ Box'],
  ['highlight', '▮ Highlight'],
  ['pen', '✎ Draw'],
  ['text', 'T Text'],
  ['blur', '▦ Hide'],
];

interface Shot {
  id: number;
  label: string;
  image: HTMLImageElement;
  annotations: Annotation[];
  thumb: string;
}

type Counts = CaptureCounts;

const bridge = panelBridge(tabId);
const tabRequest = <T>(message: PanelRequest) => bridge.tab<T>(message);
const setMode = (mode: PanelMode) => tabRequest({ type: 'panel:mode', mode });
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

async function loadImage(src: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = src;
  await image.decode();
  return image;
}

function button(label: string | Node, props: Record<string, unknown> = {}, iconName?: IconName): HTMLButtonElement {
  return h('button', { type: 'button', ...props }, iconName ? icon(iconName) : null, label);
}

/** What the recorder on the page captured (read in the page by the background). */
const readCapture = (full: boolean) => bridge.readCapture(full);

/** The visible page, without the panel in the way. */
const screenshotTab = () => bridge.screenshot();

async function crop(dataUrl: string, area: Area, ratio: number): Promise<string> {
  const image = await loadImage(dataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(area.width * ratio);
  canvas.height = Math.round(area.height * ratio);
  canvas.getContext('2d')!.drawImage(image, area.x * ratio, area.y * ratio, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

async function annotatedPng(shot: Shot): Promise<Blob> {
  const canvas = document.createElement('canvas');
  renderAnnotated(canvas, shot.image, shot.annotations);
  return canvasToPng(canvas);
}

function thumbnail(shot: Shot): string {
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 320 / shot.image.width);
  const full = document.createElement('canvas');
  renderAnnotated(full, shot.image, shot.annotations);
  canvas.width = Math.round(shot.image.width * scale);
  canvas.height = Math.round(shot.image.height * scale);
  canvas.getContext('2d')!.drawImage(full, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

function fail(text: string, action?: HTMLElement) {
  render(
    app,
    h('header', { class: 'bar' }, h('div', { class: 'brand' }, h('span', { class: 'logo' }, 'T'), h('strong', {}, 'TaskFlow')), h('span', { class: 'grow' }), button('', { class: 'ghost icon-only', 'aria-label': 'Close the panel', onclick: () => void tabRequest({ type: 'panel:close' }) }, 'close')),
    h('div', { class: 'body' }, h('div', { class: 'notice error', role: 'alert' }, icon('alert'), h('p', {}, text)), action ?? null),
  );
}

async function main(): Promise<void> {
  const connection = await getConnection();
  if (!connection) return fail('The extension isn’t connected to TaskFlow. Click the TaskFlow button in the toolbar to connect it.');
  let session: ExtensionSessionResponse;
  try {
    session = await bridge.session();
  } catch (error) {
    return fail(error instanceof BridgeNotConnectedError ? 'This connection was disconnected or expired. Click the TaskFlow button in the toolbar to connect again.' : error instanceof Error ? error.message : 'TaskFlow can’t be reached');
  }
  if (!session.projects.length) return fail('There’s no project in this workspace you can file into.');
  const page = await tabRequest<PageInfo>({ type: 'panel:page' });
  async function reportBug() {
    await ext.runtime.sendMessage({ type: 'startCapture', tabId } satisfies BackgroundMessage).catch(() => undefined);
    new Reporter(connection!, session, page).show();
  }
  const host = new URL(page.url).hostname;
  if (captionSelectors(host)) {
    const platform = host === 'meet.google.com' ? 'Google Meet' : host === 'teams.microsoft.com' ? 'Microsoft Teams' : 'Zoom';
    return showMeetingPanel(app, tabId, session, platform, reportBug);
  }
  const recovery = await recoveryCard(session);
  if (recovery) {
    render(app,h('header',{class:'bar'},h('span',{class:'logo'},'T'),h('strong',{},'TaskFlow')),
      h('div',{class:'body'},recovery,button('Report a bug',{onclick:reportBug})));
    return;
  }
  await reportBug();
}

class Reporter {
  private shots: Shot[] = [];
  private nextId = 1;
  private element: PickedElement | null = null;
  private quote: string | null = null;
  private video: { blob: Blob; seconds: number } | null = null;
  private recording: Recording | null = null;
  private recordingNote: string | null = null;
  private counts: Counts = { console: 0, errors: 0, network: 0, failed: 0, actions: 0 };
  private busy = false;
  private pollTimer = 0;

  // Form controls live for the whole session, so switching views never loses what was typed.
  private readonly project: HTMLSelectElement;
  private readonly title = h('input', { type: 'text', id: 'title', maxlength: BUG_LIMITS.title, placeholder: 'Short summary, e.g. “Branding page shows 403”', autocomplete: 'off' });
  private readonly description = h('textarea', { id: 'description', maxlength: BUG_LIMITS.text, rows: 4, placeholder: 'What happened? What were you trying to do?' });
  private readonly expected = h('textarea', { id: 'expected', maxlength: BUG_LIMITS.text, rows: 2, placeholder: 'What should have happened' });
  private readonly actual = h('textarea', { id: 'actual', maxlength: BUG_LIMITS.text, rows: 2, placeholder: 'What happened instead' });
  private readonly steps = h('textarea', { id: 'steps', rows: 3, placeholder: 'One step per line. Your recorded clicks are added for you.' });
  private readonly kind: HTMLSelectElement;
  private readonly severity: HTMLSelectElement;
  private readonly environment: HTMLSelectElement;
  private readonly includeDiagnostics = h('input', { type: 'checkbox', id: 'include-diagnostics', checked: true });
  private readonly includeReplay = h('input', { type: 'checkbox', id: 'include-replay', checked: true });
  private readonly mic = h('input', { type: 'checkbox', id: 'mic' });

  private readonly evidence = h('div', { class: 'evidence', 'aria-label': 'Attached evidence', role: 'list' });
  private readonly diagnostics = h('div', { class: 'diagnostics' });
  private readonly similar = h('div', { role: 'status' });
  private readonly status = h('p', { class: 'small', role: 'status' });
  private readonly toolStatus = h('p', { class: 'small muted', role: 'status' });

  constructor(
    private readonly connection: Connection,
    private readonly session: ExtensionSessionResponse,
    private readonly page: PageInfo,
  ) {
    const select = (id: string, options: [string, string][], value: string) => h('select', { id }, ...options.map(([option, label]) => h('option', { value: option, ...(option === value ? { selected: true } : {}) }, label)));
    this.project = select('project', session.projects.map((item) => [item.id, item.name]), session.projects[0]!.id);
    void ext.storage.local.get(LAST_PROJECT).then((stored) => {
      const last = stored[LAST_PROJECT] as string | undefined;
      if (last && session.projects.some((item) => item.id === last)) this.project.value = last;
    });
    this.kind = select('kind', BUG_KINDS.map((value) => [value, BUG_KIND_LABELS[value]]), 'bug');
    this.severity = select('severity', BUG_SEVERITIES.map((value) => [value, BUG_SEVERITY_LABELS[value]]), 'P2');
    const url = page.url;
    this.environment = select('environment', BUG_ENVIRONMENTS.map((value) => [value, BUG_ENVIRONMENT_LABELS[value]]), /localhost|127\.0\.0\.1|\.local\b|dev\./.test(url) ? 'development' : /staging|stage\.|uat/.test(url) ? 'staging' : 'production');
    if (page.selection) this.quote = page.selection;

    let similarTimer = 0;
    const checkSimilar = () => {
      window.clearTimeout(similarTimer);
      similarTimer = window.setTimeout(() => void this.lookUpSimilar(), 500);
    };
    this.title.addEventListener('input', checkSimilar);
    this.project.addEventListener('change', checkSimilar);
  }

  show(): void {
    void setMode('side');
    window.clearInterval(this.pollTimer);
    const header = h(
      'header',
      { class: 'bar' },
      h('div', { class: 'brand' }, h('span', { class: 'logo' }, 'T'), h('div', {}, h('strong', {}, 'Report a bug'), h('p', { class: 'tiny muted' }, `${this.session.workspace.name} · ${this.session.user.name}`))),
      h('span', { class: 'grow' }),
      button('', { class: 'ghost icon-only', 'aria-label': 'Settings', onclick: () => this.showSettings() }, 'more'),
      button('', { class: 'ghost icon-only', 'aria-label': 'Close the panel', onclick: () => void tabRequest({ type: 'panel:close' }) }, 'close'),
    );
    const tool = (label: string, name: IconName, hint: string, run: () => Promise<void>) =>
      h('button', { type: 'button', class: 'tool', title: hint, onclick: () => void this.guard(run) }, icon(name, 18), h('span', {}, label));
    const form = h(
      'form',
      { class: 'stack', novalidate: true, onsubmit: (event: Event) => void this.submit(event) },
      h('label', { class: 'field', for: 'title' }, h('span', {}, 'Title ', h('span', { class: 'req', 'aria-hidden': 'true' }, '*')), this.title),
      this.similar,
      h('label', { class: 'field', for: 'description' }, 'Description', this.description),
      h('div', { class: 'grid3' }, h('label', { class: 'field', for: 'severity' }, 'Severity', this.severity), h('label', { class: 'field', for: 'kind' }, 'Kind', this.kind), h('label', { class: 'field', for: 'environment' }, 'Environment', this.environment)),
      h('label', { class: 'field', for: 'project' }, 'Project', this.project),
      h(
        'details',
        { class: 'more' },
        h('summary', {}, 'Expected, actual and steps'),
        h('div', { class: 'stack' }, h('label', { class: 'field', for: 'expected' }, 'Expected result', this.expected), h('label', { class: 'field', for: 'actual' }, 'Actual result', this.actual), h('label', { class: 'field', for: 'steps' }, 'Steps to reproduce', this.steps)),
      ),
      h('section', { class: 'section', 'aria-label': 'Diagnostics' }, h('h2', {}, 'Diagnostics'), this.diagnostics),
      h('footer', { class: 'actions' }, this.status, h('button', { class: 'primary block', type: 'submit' }, 'File report')),
    );
    render(
      app,
      header,
      h(
        'div',
        { class: 'body' },
        h('p', { class: 'page-line small muted', title: this.page.url }, h('span', { class: 'dot live' }), h('span', {}, this.page.title || redactUrl(this.page.url))),
        h(
          'section',
          { class: 'section', 'aria-label': 'Capture' },
          h('h2', {}, 'Capture'),
          h(
            'div',
            { class: 'tools' },
            tool('Screenshot', 'camera', 'The visible page', () => this.screenshot()),
            tool('Select area', 'crop', 'Drag over part of the page', () => this.area()),
            tool('Pick element', 'target', 'Click the broken element on the page', () => this.pick()),
            tool('Record screen', 'video', 'Record what happens, up to a minute', () => this.record()),
            tool('Quote selection', 'quote', 'Quote the text selected on the page', () => this.useSelection()),
          ),
          h('label', { class: 'row small muted' }, this.mic, 'Record the microphone too'),
          this.toolStatus,
          this.evidence,
        ),
        form,
      ),
    );
    this.renderEvidence();
    this.renderDiagnostics();
    void this.lookUpSimilar();
    const poll = async () => {
      this.counts = (await readCapture(false).catch(() => null))?.counts ?? this.counts;
      this.renderDiagnostics();
    };
    void poll();
    this.pollTimer = window.setInterval(() => void poll(), 2000);
    this.title.focus();
  }

  /** One capture at a time; a failed one says why without losing the report. */
  private async guard(run: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    render(this.toolStatus);
    try {
      await run();
    } catch (error) {
      render(this.toolStatus, h('span', { class: 'error' }, error instanceof Error ? error.message : 'That didn’t work'));
    } finally {
      this.busy = false;
    }
  }

  private async addShot(dataUrl: string, label: string, annotations: Annotation[] = []): Promise<void> {
    const image = await loadImage(dataUrl);
    const shot: Shot = { id: this.nextId++, label, image, annotations, thumb: '' };
    shot.thumb = thumbnail(shot);
    this.shots.push(shot);
    this.renderEvidence();
  }

  private async screenshot(): Promise<void> {
    await this.addShot(await screenshotTab(), 'Screenshot');
  }

  private async area(): Promise<void> {
    const area = await tabRequest<Area | null>({ type: 'panel:area' });
    if (!area) return;
    // Let the selection overlay go before the capture.
    await new Promise((resolve) => setTimeout(resolve, 120));
    await this.addShot(await crop(await screenshotTab(), area, this.page.devicePixelRatio || 1), 'Area');
  }

  private async pick(): Promise<void> {
    const element = await tabRequest<PickedElement | null>({ type: 'panel:pick' });
    if (!element) return;
    this.element = element;
    if (!this.title.value.trim()) this.title.value = `Problem with “${element.description}”`.slice(0, BUG_LIMITS.title);
    await new Promise((resolve) => setTimeout(resolve, 150));
    const ratio = this.page.devicePixelRatio || 1;
    const { x, y, width, height } = element.rect;
    // The picked element, boxed on a screenshot of the page.
    await this.addShot(await screenshotTab(), 'Element', [{ tool: 'rect', color: ANNOTATION_COLORS[0], from: { x: x * ratio - 4, y: y * ratio - 4 }, to: { x: (x + width) * ratio + 4, y: (y + height) * ratio + 4 } }]);
  }

  private async useSelection(): Promise<void> {
    const { text } = await tabRequest<{ text: string }>({ type: 'panel:selection' });
    if (!text) {
      render(this.toolStatus, 'Select some text on the page first, then press Quote selection.');
      return;
    }
    this.quote = text;
    this.renderEvidence();
  }

  // ── Screen recording: the panel shrinks to a small bar with a timer and a Stop button ──────────
  private async record(): Promise<void> {
    if (this.recording) return;
    const time = h('span', { class: 'mono' }, '0:00');
    const stop = button('Stop', { class: 'stop', 'aria-label': 'Stop recording' }, 'stop');
    let recording: Recording;
    try {
      recording = await startRecording({ microphone: this.mic.checked, onTick: (seconds) => (time.textContent = `${clock(seconds)} / 1:00`) });
    } catch (error) {
      if (error instanceof Error && /NotAllowed|Permission|denied|cancel/i.test(`${error.name} ${error.message}`)) {
        throw new Error('Recording was cancelled, or this page doesn’t allow screen recording.', { cause: error });
      }
      throw error;
    }
    this.recording = recording;
    const started = Date.now();
    const stopNow = () => {
      stop.disabled = true;
      stop.lastChild!.textContent = 'Stopping…';
      void recording.stop();
    };
    // The bar stays the same element while recording, so Stop is always clickable.
    stop.addEventListener('click', stopNow);
    // The toolbar button stops a recording too (the page's content script sends this).
    const fromToolbar = (message: unknown) => {
      const typed = message as { type?: string; tabId?: number } | null;
      if (typed?.type === 'panelStopRecording' && typed.tabId === tabId) stopNow();
      return false;
    };
    ext.runtime.onMessage.addListener(fromToolbar);
    // While recording: screenshots, and drawing on the page (the video shows the marks).
    const taken = h('span', { class: 'tiny muted', 'aria-live': 'polite' });
    const snap = button('', { class: 'icon-only mini-tool', title: 'Take a screenshot', 'aria-label': 'Take a screenshot while recording' }, 'camera');
    // Not through guard(): the recording itself holds it until it ends.
    let snapping = false;
    snap.addEventListener('click', () => {
      if (snapping) return;
      snapping = true;
      void screenshotTab()
        .then((image) => this.addShot(image, 'Screenshot'))
        .then(() => (taken.textContent = count(this.shots.length, 'screenshot')))
        .catch(() => (taken.textContent = 'Screenshot failed'))
        .finally(() => (snapping = false));
    });
    let drawing = false;
    const draw = button('', { class: 'icon-only mini-tool', title: 'Draw on the page', 'aria-label': 'Draw on the page', 'aria-pressed': 'false' }, 'pen');
    draw.addEventListener('click', () => {
      drawing = !drawing;
      draw.setAttribute('aria-pressed', String(drawing));
      void tabRequest({ type: 'panel:draw', action: drawing ? 'on' : 'off' });
    });
    const clear = button('', { class: 'icon-only mini-tool', title: 'Clear the drawing', 'aria-label': 'Clear the drawing' }, 'trash');
    clear.addEventListener('click', () => {
      drawing = false;
      draw.setAttribute('aria-pressed', 'false');
      void tabRequest({ type: 'panel:draw', action: 'clear' });
    });
    window.clearInterval(this.pollTimer);
    render(app, h('div', { class: 'mini', role: 'status', 'aria-label': 'Recording' }, h('span', { class: 'dot live' }), h('strong', {}, 'Recording'), time, taken, h('span', { class: 'grow' }), snap, draw, clear, stop));
    await setMode('mini');
    try {
      const blob = await recording.ended;
      // A browser can hand back nothing (0 bytes): say so rather than fail the upload later.
      this.video = blob.size > 0 ? { blob, seconds: Math.round((Date.now() - started) / 1000) } : null;
      if (!this.video) this.recordingNote = 'The recording came out empty (the browser captured nothing). Try again, sharing this tab or window.';
    } catch {
      this.video = null;
    } finally {
      ext.runtime.onMessage.removeListener(fromToolbar);
      this.recording = null;
      this.show();
      if (this.recordingNote) render(this.toolStatus, h('span', { class: 'error' }, this.recordingNote));
      this.recordingNote = null;
    }
  }

  // ── Evidence list ─────────────────────────────────────────────────────────
  private renderEvidence(): void {
    const items: HTMLElement[] = [];
    for (const shot of this.shots) {
      items.push(
        h(
          'div',
          { class: 'item', role: 'listitem' },
          h('img', { src: shot.thumb, alt: `${shot.label} ${shot.id}` }),
          h('div', { class: 'grow' }, h('strong', {}, shot.label), h('p', { class: 'tiny muted' }, shot.annotations.length ? count(shot.annotations.length, 'mark') : 'No marks yet')),
          button('Annotate', { class: 'small', onclick: () => this.annotate(shot) }, 'pen'),
          button('', { class: 'ghost icon-only', 'aria-label': `Remove ${shot.label.toLowerCase()} ${shot.id}`, onclick: () => {
            this.shots = this.shots.filter((other) => other !== shot);
            this.renderEvidence();
          } }, 'trash'),
        ),
      );
    }
    if (this.video) {
      const { blob, seconds } = this.video;
      items.push(
        h(
          'div',
          { class: 'item', role: 'listitem' },
          h('span', { class: 'badge' }, icon('video', 18)),
          h('div', { class: 'grow' }, h('strong', {}, 'Screen recording'), h('p', { class: 'tiny muted' }, `${clock(seconds)} · ${(blob.size / 1024 / 1024).toFixed(1)} MB`)),
          button('', { class: 'ghost icon-only', 'aria-label': 'Remove the recording', onclick: () => {
            this.video = null;
            this.renderEvidence();
          } }, 'trash'),
        ),
      );
    }
    if (this.element) {
      items.push(
        h(
          'div',
          { class: 'item', role: 'listitem' },
          h('span', { class: 'badge' }, icon('target', 18)),
          h('div', { class: 'grow' }, h('strong', {}, this.element.description), h('p', { class: 'tiny muted mono clip' }, this.element.selector)),
          button('', { class: 'ghost icon-only', 'aria-label': 'Remove the element', onclick: () => {
            this.element = null;
            this.renderEvidence();
          } }, 'trash'),
        ),
      );
    }
    if (this.quote) {
      items.push(
        h(
          'div',
          { class: 'item', role: 'listitem' },
          h('span', { class: 'badge' }, icon('quote', 18)),
          h('blockquote', { class: 'grow small' }, `“${this.quote.length > 180 ? `${this.quote.slice(0, 180)}…` : this.quote}”`),
          button('', { class: 'ghost icon-only', 'aria-label': 'Remove the quote', onclick: () => {
            this.quote = null;
            this.renderEvidence();
          } }, 'trash'),
        ),
      );
    }
    render(this.evidence, ...(items.length ? items : [h('p', { class: 'empty small muted' }, 'Add a screenshot, an area, the broken element or a recording. They’re attached to the report.')]));
  }

  private renderDiagnostics(): void {
    const { console: lines, errors, network, failed, actions } = this.counts;
    const chip = (text: string, tone = '') => h('span', { class: `chip ${tone}` }, text);
    const any = lines + network + actions > 0;
    render(
      this.diagnostics,
      h('div', { class: 'chips' }, chip(count(errors, 'error'), errors ? 'bad' : ''), chip(`${failed} failed request${failed === 1 ? '' : 's'}`, failed ? 'bad' : ''), chip(count(actions, 'action')), chip(count(network, 'request'))),
      any
        ? null
        : h('p', { class: 'tiny muted' }, 'Capturing started when you opened this panel. Reproduce the bug now and the errors, requests and clicks show up here. To always have them, turn on “Capture on every site” in settings.'),
      h('label', { class: 'row small' }, this.includeDiagnostics, h('span', { class: 'grow' }, 'Attach console, network and clicks (passwords, tokens and cookies are removed)')),
      h('label', { class: 'row small' }, this.includeReplay, h('span', { class: 'grow' }, 'Attach a session replay of the last minute or so (everything typed is masked)')),
    );
  }

  private async lookUpSimilar(): Promise<void> {
    const text = this.title.value.trim();
    if (text.length < 4) return render(this.similar);
    const found = await bridge.similar(this.project.value, text).catch(() => []);
    render(
      this.similar,
      found.length
        ? h(
            'div',
            { class: 'notice warn small', role: 'region', 'aria-label': 'Similar reports' },
            icon('layers'),
            h(
              'div',
              { class: 'grow stack similar' },
              h('strong', {}, 'Similar reports already exist'),
              h('p', { class: 'tiny muted' }, 'Add what you captured to one of them instead of filing a duplicate.'),
              ...found.slice(0, 3).map((bug) =>
                h(
                  'div',
                  { class: 'similar-row' },
                  h('span', { class: 'grow' }, `#${bug.number} ${bug.title} · ${Math.round(bug.score * 100)}% alike`),
                  button('Open', { class: 'small', 'aria-label': `Open #${bug.number}`, onclick: () => void bridge.open(this.bugLink(bug.taskId)) }, 'external'),
                  button(`Add to #${bug.number}`, { class: 'small primary', onclick: () => void this.addTo(bug) }),
                ),
              ),
            ),
          )
        : null,
    );
  }

  // ── Annotation editor: the panel covers the page while marking up a screenshot ────────────────
  private annotate(shot: Shot): void {
    window.clearInterval(this.pollTimer);
    void setMode('full');
    const canvas = h('canvas', { 'aria-label': 'Screenshot (draw on it to point at the problem)' });
    const annotations = [...shot.annotations];
    let tool: AnnotationTool = 'arrow';
    let color: string = ANNOTATION_COLORS[0];
    let draft: Annotation | null = null;
    const redraw = () => {
      renderAnnotated(canvas, shot.image, annotations);
      if (draft) drawAnnotation(canvas.getContext('2d')!, draft);
    };
    const point = (event: PointerEvent): Point => {
      const rect = canvas.getBoundingClientRect();
      return { x: ((event.clientX - rect.left) / rect.width) * canvas.width, y: ((event.clientY - rect.top) / rect.height) * canvas.height };
    };
    const textInput = h('input', { type: 'text', placeholder: 'Text, then click the image', maxlength: 120, 'aria-label': 'Text to place', class: 'text-tool', style: 'display:none' });
    canvas.addEventListener('pointerdown', (event) => {
      const at = point(event);
      if (tool === 'text') {
        if (textInput.value.trim()) annotations.push({ tool: 'text', color, at, text: textInput.value.trim() });
        redraw();
        return;
      }
      canvas.setPointerCapture(event.pointerId);
      draft = tool === 'pen' ? { tool: 'pen', color, points: [at] } : { tool, color, from: at, to: at };
    });
    canvas.addEventListener('pointermove', (event) => {
      if (!draft) return;
      const at = point(event);
      if (draft.tool === 'pen') draft.points.push(at);
      else if (draft.tool !== 'text') draft.to = at;
      redraw();
    });
    const finish = () => {
      if (draft) annotations.push(draft);
      draft = null;
      redraw();
    };
    canvas.addEventListener('pointerup', finish);
    canvas.addEventListener('pointercancel', finish);
    const tools = TOOLS.map(([value, label]) =>
      h('button', { type: 'button', class: 'small', 'aria-pressed': String(value === tool), onclick: (event: Event) => {
        tool = value;
        for (const other of tools) other.setAttribute('aria-pressed', String(other === event.currentTarget));
        textInput.style.display = tool === 'text' ? '' : 'none';
      } }, label),
    );
    const swatches = ANNOTATION_COLORS.map((value) =>
      h('button', { type: 'button', class: 'swatch', style: `background:${value}`, 'aria-label': `Colour ${value}`, 'aria-pressed': String(value === color), onclick: (event: Event) => {
        color = value;
        for (const other of swatches) other.setAttribute('aria-pressed', String(other === event.currentTarget));
      } }),
    );
    render(
      app,
      h(
        'div',
        { class: 'editor' },
        h(
          'header',
          { class: 'bar' },
          h('strong', {}, `Annotate ${shot.label.toLowerCase()}`),
          h('div', { class: 'row', role: 'toolbar', 'aria-label': 'Annotation tools' }, ...tools, textInput, h('span', { class: 'sep' }), ...swatches, button('↶ Undo', { class: 'small', onclick: () => {
            annotations.pop();
            redraw();
          } })),
          h('span', { class: 'grow' }),
          button('Cancel', { onclick: () => this.show() }),
          button('Done', { class: 'primary', onclick: () => {
            shot.annotations = annotations;
            shot.thumb = thumbnail(shot);
            this.show();
          } }, 'check'),
        ),
        h('div', { class: 'canvas-wrap' }, canvas),
      ),
    );
    redraw();
  }

  // ── Settings ──────────────────────────────────────────────────────────────
  private async showSettings(): Promise<void> {
    // Chrome gives the panel the permissions API; Firefox doesn't (the background checks there).
    const permissions = (ext as { permissions?: typeof ext.permissions }).permissions;
    const state = (await ext.runtime.sendMessage({ type: 'alwaysCaptureState' } satisfies BackgroundMessage).catch(() => null)) as { on?: boolean } | null;
    const message = h('p', { class: 'small', role: 'status' });
    const toggle = h('input', { type: 'checkbox', checked: Boolean(state?.on), onchange: async (event: Event) => {
      const box = event.target as HTMLInputElement;
      const on = box.checked;
      try {
        if (on && permissions && !(await permissions.request({ origins: ALL_SITES }))) {
          box.checked = false;
          return;
        }
        const result = (await ext.runtime.sendMessage({ type: 'setAlwaysCapture', on } satisfies BackgroundMessage)) as { ok: boolean; error?: string };
        if (!result.ok) throw new Error(result.error ?? 'Could not change it');
        if (!on && permissions) await permissions.remove({ origins: ALL_SITES }).catch(() => false);
        render(message, on ? 'Capturing on every site from the next page load.' : 'Turned off.');
      } catch (error) {
        box.checked = !on;
        render(message, h('span', { class: 'error' }, error instanceof Error ? error.message : 'Could not change it'));
      }
    } });
    render(
      app,
      h('header', { class: 'bar' }, button('← Back', { class: 'ghost', onclick: () => this.show() }), h('strong', {}, 'Settings'), h('span', { class: 'grow' })),
      h(
        'div',
        { class: 'body stack' },
        h('div', { class: 'card stack' }, h('strong', {}, this.session.workspace.name), h('p', { class: 'small muted' }, `${this.session.user.name} · ${new URL(this.connection.server).host}`)),
        h('label', { class: 'row small card' }, toggle, h('span', { class: 'grow' }, h('strong', {}, 'Capture on every site'), h('br'), h('span', { class: 'muted' }, 'Console, network, clicks and a replay are kept in memory on every page, so they’re there when a bug happens. Nothing is sent unless you file a report.'))),
        message,
        button('Open TaskFlow', { onclick: () => void bridge.open(this.connection.server) }, 'external'),
        button('Disconnect this browser', { class: 'danger', onclick: async () => {
          await bridge.disconnect();
          await tabRequest({ type: 'panel:close' });
        } }),
      ),
    );
  }

  // ── Filing ────────────────────────────────────────────────────────────────
  private async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.title.value.trim()) {
      render(this.status, h('span', { class: 'error' }, 'Give the report a title'));
      this.title.focus();
      return;
    }
    if (this.video && this.video.blob.size > 10 * 1024 * 1024) {
      render(this.status, h('span', { class: 'error' }, 'The recording is over 10 MB. Remove it and record a shorter clip.'));
      return;
    }
    const submit = (event as SubmitEvent).submitter as HTMLButtonElement | null;
    if (submit) submit.disabled = true;
    try {
      render(this.status, 'Collecting diagnostics…');
      const { capture, replay } = await readCapture(true).catch(() => ({ capture: null, replay: null }));
      render(this.status, 'Filing…');
      await ext.storage.local.set({ [LAST_PROJECT]: this.project.value });
      const { browser, os } = parseUserAgent(this.page.userAgent);
      const manual = this.steps.value.split('\n').map((line) => line.trim()).filter(Boolean).slice(0, BUG_LIMITS.steps);
      if (this.element) manual.push(`Look at “${this.element.description}” (${this.element.selector})`.slice(0, BUG_LIMITS.stepText));
      const description = [this.description.value.trim(), this.quote ? `> ${this.quote.replace(/\n/g, ' ')}` : ''].filter(Boolean).join('\n\n').slice(0, BUG_LIMITS.text);
      const bug = await bridge.report({
        spaceId: this.project.value,
        title: this.title.value.trim(),
        description: description || null,
        kind: this.kind.value as never,
        severity: this.severity.value as never,
        environment: this.environment.value as never,
        expected: this.expected.value.trim() || null,
        actual: this.actual.value.trim() || null,
        steps: manual,
        context: { pageUrl: redactUrl(this.page.url), browser, os, viewport: this.page.viewport, userAgent: this.page.userAgent.slice(0, 500) },
        captureJson: this.includeDiagnostics.checked && capture ? JSON.stringify(capture) : null,
      });
      const problems = await this.uploadEvidence(bug.taskId, replay);
      this.done(`Filed #${bug.number}`, bug.taskId, bug.title, `${this.connection.server}${bug.url}`, problems);
    } catch (error) {
      if (submit) submit.disabled = false;
      render(this.status, h('span', { class: 'error' }, error instanceof BridgeNotConnectedError ? 'The connection was disconnected. Connect again from the toolbar button, then file.' : error instanceof Error ? error.message : 'Filing failed'));
    }
  }

  private bugLink(taskId: string): string {
    return `${this.connection.server}/w/${this.session.workspace.id}/p/${this.project.value}/bugs?task=${taskId}`;
  }

  /** Screenshots, the session replay and the recording, onto a report; returns what didn't upload. */
  private async uploadEvidence(taskId: string, replay: ReplayEvent[] | null): Promise<string[]> {
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const problems: string[] = [];
    const upload = async (what: string, file: Blob, name: string) => {
      if (file.size === 0) {
        problems.push(`${what}: it was empty`);
        return;
      }
      render(this.status, `Uploading the ${what}…`);
      const result = await bridge.upload(taskId, file, name).catch((error: unknown) => ({ attachment: null, error: error instanceof Error ? error.message : 'failed' }));
      if (result.error) problems.push(`${what}: ${result.error}`);
    };
    for (const [index, shot] of this.shots.entries()) await upload(shot.label.toLowerCase(), await annotatedPng(shot), `${shot.label.toLowerCase()}-${stamp}-${index + 1}.png`);
    if (this.includeReplay.checked && replay && replay.length > 1) {
      const file = replayFile(replay);
      if (file) await upload('session replay', file, file.name);
    }
    if (this.video) await upload('recording', this.video.blob, `recording-${stamp}.${this.video.blob.type.includes('mp4') ? 'mp4' : 'webm'}`);
    return problems;
  }

  /**
   * "Add to #n": instead of a duplicate, this reporter's evidence goes onto the existing report:
   * the files are attached and what they wrote (with the page, browser and steps) is a comment.
   */
  private async addTo(bug: SimilarBugResponse): Promise<void> {
    if (this.busy) return;
    if (this.video && this.video.blob.size > 10 * 1024 * 1024) {
      render(this.status, h('span', { class: 'error' }, 'The recording is over 10 MB. Remove it and record a shorter clip.'));
      return;
    }
    this.busy = true;
    try {
      render(this.status, `Adding to #${bug.number}…`);
      const { replay } = await readCapture(true).catch(() => ({ replay: null }));
      const { browser, os } = parseUserAgent(this.page.userAgent);
      const steps = this.steps.value.split('\n').map((line) => line.trim()).filter(Boolean);
      if (this.element) steps.push(`Look at “${this.element.description}” (${this.element.selector})`);
      const lines = [
        `Seen again${this.title.value.trim() ? `: ${this.title.value.trim()}` : ''}`,
        this.description.value.trim(),
        this.quote ? `> ${this.quote.replace(/\n/g, ' ')}` : '',
        this.expected.value.trim() ? `Expected: ${this.expected.value.trim()}` : '',
        this.actual.value.trim() ? `Actual: ${this.actual.value.trim()}` : '',
        steps.length ? `Steps:\n${steps.map((step, index) => `${index + 1}. ${step}`).join('\n')}` : '',
        `Page: ${redactUrl(this.page.url)} · ${[browser, os, this.page.viewport].filter(Boolean).join(' · ')}`,
        `Severity here: ${this.severity.value} · ${BUG_ENVIRONMENT_LABELS[this.environment.value as keyof typeof BUG_ENVIRONMENT_LABELS] ?? this.environment.value}`,
      ];
      await bridge.comment(bug.taskId, lines.filter(Boolean).join('\n\n').slice(0, COMMENT_BODY_MAX));
      const problems = await this.uploadEvidence(bug.taskId, replay);
      this.done(`Added to #${bug.number}`, bug.taskId, bug.title, this.bugLink(bug.taskId), problems);
    } catch (error) {
      render(this.status, h('span', { class: 'error' }, error instanceof BridgeNotConnectedError ? 'The connection was disconnected. Connect again from the toolbar button.' : error instanceof Error ? error.message : 'Adding failed'));
    } finally {
      this.busy = false;
    }
  }

  private done(heading: string, taskId: string, title: string, link: string, problems: string[]): void {
    window.clearInterval(this.pollTimer);
    const prompt = h('pre', { class: 'prompt', 'data-testid': 'ai-prompt' }, 'Building the prompt…');
    const copyState = h('span', {}, 'Copy prompt for AI');
    let text = '';
    void bridge
      .fixContext(taskId)
      .then((value) => {
        text = value;
        prompt.textContent = value;
      })
      .catch(() => (prompt.textContent = 'The prompt couldn’t be built. Open the report in TaskFlow to copy it.'));
    render(
      app,
      h('header', { class: 'bar' }, h('div', { class: 'brand' }, h('span', { class: 'logo ok' }, icon('check')), h('strong', {}, heading)), h('span', { class: 'grow' }), button('', { class: 'ghost icon-only', 'aria-label': 'Close the panel', onclick: () => void tabRequest({ type: 'panel:close' }) }, 'close')),
      h(
        'div',
        { class: 'body stack' },
        h('h1', { class: 'title' }, title),
        problems.length ? h('div', { class: 'notice error small' }, icon('alert'), h('p', {}, `Some files didn’t upload (${problems.join('; ')}). Add them on the task.`)) : null,
        h('div', { class: 'row' }, button('Open in TaskFlow', { class: 'primary', onclick: () => void bridge.open(link) }, 'external'), button('Report another', { onclick: () => location.reload() })),
        h(
          'section',
          { class: 'card stack ai', 'aria-label': 'Fix with AI' },
          h('div', { class: 'row' }, icon('bot', 18), h('strong', { class: 'grow' }, 'Fix with AI')),
          h('p', { class: 'small muted' }, 'Paste this into your AI assistant: the report, steps, errors with stacks and failed requests, already redacted. Agents connected over MCP can read it with the bugFixContext tool.'),
          h('button', { type: 'button', class: 'block', onclick: async () => {
            if (!text) return;
            await navigator.clipboard.writeText(text).catch(() => undefined);
            copyState.textContent = 'Copied';
            window.setTimeout(() => (copyState.textContent = 'Copy prompt for AI'), 2000);
          } }, icon('copy'), copyState),
          prompt,
        ),
      ),
    );
  }
}

void main().catch((error: unknown) => fail(error instanceof Error ? error.message : 'Something went wrong'));
