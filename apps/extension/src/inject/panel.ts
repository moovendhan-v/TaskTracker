import { pickElement, type PickedElement } from '@taskflow/bug-capture';

/**
 * The reporter's side panel on the page. Runs as a content script (isolated world): it adds one
 * host element with a closed shadow root holding the panel, which is an extension page in an
 * iframe, so the page's styles and scripts can't reach the form or the token. The panel asks this
 * script to change its size, to step aside for a screenshot, to let the reporter pick an element
 * or drag over an area, and for the text the reporter selected on the page.
 */

export type PanelMode = 'side' | 'mini' | 'full';
export type PanelRequest =
  | { type: 'panel:toggle'; tabId: number }
  | { type: 'panel:open'; tabId: number }
  | { type: 'panel:close' }
  | { type: 'panel:mode'; mode: PanelMode }
  | { type: 'panel:hide' }
  | { type: 'panel:show' }
  | { type: 'panel:pick' }
  | { type: 'panel:area' }
  | { type: 'panel:selection' }
  | { type: 'panel:page' };

export interface PageInfo {
  url: string;
  title: string;
  viewport: string;
  devicePixelRatio: number;
  userAgent: string;
  selection: string;
}

export type Area = { x: number; y: number; width: number; height: number };

const IGNORE = 'data-bug-capture-ignore';
const WIDTH = 400;
const state = window as unknown as { __taskflowPanel?: { handle(message: PanelRequest): Promise<unknown> } };

if (!state.__taskflowPanel) {
  let host: HTMLDivElement | null = null;
  let frame: HTMLIFrameElement | null = null;
  let mode: PanelMode = 'side';
  // Remembered when the panel opens, because clicking into the panel clears the page's selection.
  let selection = '';

  const readSelection = () => (window.getSelection()?.toString() ?? '').replace(/\s+/g, ' ').trim().slice(0, 2_000);

  const place = () => {
    if (!host) return;
    const base = { position: 'fixed', zIndex: '2147483647', border: '0', margin: '0', padding: '0', display: 'block', colorScheme: 'normal' };
    const styles: Record<PanelMode, Partial<CSSStyleDeclaration>> = {
      side: { top: '0', right: '0', bottom: '0', left: 'auto', width: `${WIDTH}px`, maxWidth: '100vw', height: '100vh', boxShadow: '-12px 0 32px rgba(0,0,0,.18)', borderRadius: '0' },
      mini: { top: 'auto', right: '16px', bottom: '16px', left: 'auto', width: '340px', height: '64px', boxShadow: '0 10px 30px rgba(0,0,0,.3)', borderRadius: '14px', overflow: 'hidden' },
      full: { top: '0', right: '0', bottom: '0', left: '0', width: '100vw', height: '100vh', boxShadow: 'none', borderRadius: '0' },
    };
    Object.assign(host.style, base, styles[mode]);
  };

  const open = (tabId: number) => {
    selection = readSelection() || selection;
    if (host) {
      host.style.display = 'block';
      return;
    }
    host = document.createElement('div');
    host.setAttribute(IGNORE, '');
    host.setAttribute('data-private', '');
    const root = host.attachShadow({ mode: 'closed' });
    frame = document.createElement('iframe');
    frame.src = chrome.runtime.getURL(`panel.html?tab=${tabId}`);
    frame.title = 'TaskFlow bug reporter';
    // Screen recording and the microphone happen in the panel, which is a frame of this page.
    frame.allow = 'display-capture; microphone; clipboard-write';
    Object.assign(frame.style, { width: '100%', height: '100%', border: '0', display: 'block', background: 'transparent' });
    root.append(frame);
    mode = 'side';
    place();
    document.documentElement.append(host);
  };

  const close = () => {
    host?.remove();
    host = null;
    frame = null;
  };

  /** Drag a rectangle over the page; resolves with it in viewport pixels, or null on Escape. */
  const selectArea = () =>
    new Promise<Area | null>((resolve) => {
      const layer = document.createElement('div');
      layer.setAttribute(IGNORE, '');
      Object.assign(layer.style, { position: 'fixed', inset: '0', zIndex: '2147483647', cursor: 'crosshair', background: 'rgba(15,23,42,.25)' });
      const box = document.createElement('div');
      Object.assign(box.style, { position: 'fixed', border: '2px solid #ea580c', background: 'rgba(234,88,12,.12)', display: 'none', pointerEvents: 'none', boxShadow: '0 0 0 9999px rgba(15,23,42,.35)' });
      const hint = document.createElement('div');
      hint.textContent = 'Drag over the area with the problem · Esc to cancel';
      Object.assign(hint.style, { position: 'fixed', top: '12px', left: '50%', transform: 'translateX(-50%)', padding: '6px 12px', borderRadius: '6px', background: '#111', color: '#fff', font: '13px system-ui, sans-serif', pointerEvents: 'none' });
      layer.append(box, hint);
      document.documentElement.append(layer);
      let start: { x: number; y: number } | null = null;
      let rect: Area | null = null;
      const finish = (result: Area | null) => {
        layer.remove();
        document.removeEventListener('keydown', onKey, true);
        resolve(result);
      };
      const onKey = (event: KeyboardEvent) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        finish(null);
      };
      layer.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        layer.setPointerCapture(event.pointerId);
        start = { x: event.clientX, y: event.clientY };
        hint.style.display = 'none';
      });
      layer.addEventListener('pointermove', (event) => {
        if (!start) return;
        rect = { x: Math.min(start.x, event.clientX), y: Math.min(start.y, event.clientY), width: Math.abs(event.clientX - start.x), height: Math.abs(event.clientY - start.y) };
        Object.assign(box.style, { display: 'block', left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.width}px`, height: `${rect.height}px` });
      });
      layer.addEventListener('pointerup', () => finish(rect && rect.width > 8 && rect.height > 8 ? rect : null));
      document.addEventListener('keydown', onKey, true);
    });

  /** Runs `work` with the panel out of the way (for picking, area selection and screenshots). */
  const aside = async <T>(work: () => Promise<T>): Promise<T> => {
    if (host) host.style.visibility = 'hidden';
    try {
      return await work();
    } finally {
      if (host) host.style.visibility = 'visible';
    }
  };

  const handle = async (message: PanelRequest): Promise<unknown> => {
    switch (message.type) {
      case 'panel:toggle':
        if (host && host.style.display !== 'none') close();
        else open(message.tabId);
        return { open: Boolean(host) };
      case 'panel:open':
        open(message.tabId);
        return { open: true };
      case 'panel:close':
        close();
        return { open: false };
      case 'panel:mode':
        mode = message.mode;
        place();
        return { mode };
      case 'panel:hide':
        if (host) host.style.visibility = 'hidden';
        // Two frames, so the hidden panel is really off the screen before the capture.
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return { ok: true };
      case 'panel:show':
        if (host) host.style.visibility = 'visible';
        return { ok: true };
      case 'panel:pick':
        return aside(() => pickElement({ ignoreAttribute: IGNORE })) as Promise<PickedElement | null>;
      case 'panel:area':
        return aside(selectArea);
      case 'panel:selection':
        return { text: readSelection() || selection };
      case 'panel:page':
        return {
          url: location.href,
          title: document.title,
          viewport: `${window.innerWidth}x${window.innerHeight}`,
          devicePixelRatio: window.devicePixelRatio,
          userAgent: navigator.userAgent,
          selection: readSelection() || selection,
        } satisfies PageInfo;
    }
  };

  state.__taskflowPanel = { handle };
  chrome.runtime.onMessage.addListener((message: unknown, _sender: unknown, respond: (response: unknown) => void) => {
    const typed = message as PanelRequest;
    if (typeof typed?.type !== 'string' || !typed.type.startsWith('panel:')) return false;
    handle(typed).then(respond, (error: unknown) => respond({ error: error instanceof Error ? error.message : String(error) }));
    return true;
  });
}

declare const chrome: {
  runtime: {
    getURL(path: string): string;
    onMessage: { addListener(listener: (message: unknown, sender: unknown, respond: (response: unknown) => void) => boolean): void };
  };
};
