import { ext } from '../browser.js';
import { captionSelectors } from '../meeting-sites.js';
import { AI_LIMITS } from '@taskflow/shared-types';

const site = captionSelectors(location.hostname);
if (site && !document.getElementById('taskflow-caption-control')) {
  const host = document.createElement('div');
  host.id = 'taskflow-caption-control';
  host.style.cssText = 'position:fixed;left:24px;bottom:88px;z-index:2147483647';
  const button = document.createElement('button');
  button.textContent = 'Capture captions to TaskFlow';
  button.style.cssText = 'background:#232634;color:white;border:1px solid #888;border-radius:8px;padding:12px;cursor:pointer';
  host.attachShadow({ mode: 'closed' }).append(button);
  document.body.append(host);
  const lines: string[] = [];
  const seen = new WeakMap<Element, { index: number; speaker: string; text: string; at: string }>();
  let size = 0;
  const scan = () => {
    for (const row of document.querySelectorAll(site.row)) {
      const text = row.querySelector(site.text)?.textContent?.trim();
      const speaker = row.querySelector(site.speaker)?.textContent?.trim() ?? '';
      if (!text) continue;
      const previous = seen.get(row);
      if (previous?.speaker === speaker && previous.text === text) continue;
      const revising = previous && previous.speaker === speaker && (text.startsWith(previous.text) || previous.text.startsWith(text));
      const index = revising ? previous.index : lines.length;
      const at = revising ? previous.at : new Date().toISOString();
      const line = '[' + at + '] ' + (speaker ? speaker + ': ' : '') + text;
      const separator = index === lines.length && lines.length > 0 ? 1 : 0;
      size += separator - (lines[index]?.length ?? 0);
      const room = AI_LIMITS.sourceChars - size;
      if (room > 0) lines[index] = line.slice(0, room);
      size += lines[index]?.length ?? 0;
      seen.set(row, { index, speaker, text, at });
      if (size >= AI_LIMITS.sourceChars) {
        observer.disconnect();
        button.textContent = 'Caption limit reached · Review minutes';
        return;
      }
    }
  };
  const observer = new MutationObserver(scan);
  let started = false;
  button.onclick = async (event) => {
    if (!event.isTrusted) return;
    if (!started) {
      started = true;
      observer.observe(document.body, { subtree: true, childList: true, characterData: true });
      button.textContent = 'Stop and generate minutes';
      scan();
      return;
    }
    if (!lines.length) {
      button.textContent = 'Turn on live captions · Waiting for speech';
      return;
    }
    observer.disconnect();
    button.disabled = true;
    try {
      const reply = await ext.runtime.sendMessage<{ ok: boolean; error?: string }>({ type: 'reviewCaptions', transcript: lines.join('\n') });
      if (!reply.ok) throw new Error(reply.error);
      host.remove();
    } catch {
      button.textContent = 'Sign in to TaskFlow · Retry review';
      button.disabled = false;
    }
  };
}
