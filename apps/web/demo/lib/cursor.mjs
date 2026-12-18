// A fake on-screen cursor, a click ripple and a caption bar, injected into the page — plus
// cursor-aware actions. Playwright's real pointer does NOT appear in recordVideo, so a visible
// marker is what makes a scripted run read like a person using the app. The helpers also solve the
// two things scripted demos always trip on: targeting the VISIBLE element among hidden duplicates,
// and scrolling a target into view before touching it.

// Injected into every document. Kept as one function so it can be passed to addInitScript.
const OVERLAY = () => {
  if (window.__demoOverlay) return;
  window.__demoOverlay = true;
  const cursor = document.createElement('div');
  Object.assign(cursor.style, {
    position: 'fixed', left: '-100px', top: '-100px', width: '22px', height: '22px',
    borderRadius: '50%', background: 'rgba(37,99,235,.35)', border: '2px solid #fff',
    boxShadow: '0 1px 6px rgba(0,0,0,.45)', zIndex: 2147483647, pointerEvents: 'none',
    transform: 'translate(-50%,-50%)',
    transition: 'left .45s cubic-bezier(.22,.61,.36,1), top .45s cubic-bezier(.22,.61,.36,1)',
  });
  const ripple = document.createElement('div');
  Object.assign(ripple.style, {
    position: 'fixed', left: '-100px', top: '-100px', width: '22px', height: '22px',
    borderRadius: '50%', border: '2px solid rgba(37,99,235,.9)', zIndex: 2147483646,
    pointerEvents: 'none', opacity: '0', transform: 'translate(-50%,-50%) scale(1)',
  });
  const caption = document.createElement('div');
  Object.assign(caption.style, {
    position: 'fixed', left: '50%', bottom: '28px', transform: 'translateX(-50%)',
    maxWidth: '80vw', padding: '10px 16px', borderRadius: '10px', color: '#fff',
    font: '500 15px/1.4 system-ui, -apple-system, sans-serif', background: 'rgba(17,24,39,.82)',
    zIndex: 2147483647, pointerEvents: 'none', opacity: '0', transition: 'opacity .3s ease',
  });
  const mount = () => (document.body || document.documentElement).append(cursor, ripple, caption);
  if (document.body) mount(); else window.addEventListener('DOMContentLoaded', mount);

  window.__demoMove = (x, y) => { cursor.style.left = x + 'px'; cursor.style.top = y + 'px'; };
  window.__demoRipple = (x, y) => {
    ripple.style.transition = 'none';
    ripple.style.left = x + 'px'; ripple.style.top = y + 'px';
    ripple.style.opacity = '1'; ripple.style.transform = 'translate(-50%,-50%) scale(1)';
    requestAnimationFrame(() => {
      ripple.style.transition = 'transform .45s ease, opacity .45s ease';
      ripple.style.transform = 'translate(-50%,-50%) scale(2.4)'; ripple.style.opacity = '0';
    });
  };
  window.__demoCaption = (t) => { caption.textContent = t || ''; caption.style.opacity = t ? '1' : '0'; };
};

export async function installOverlay(page) {
  await page.addInitScript(OVERLAY);                 // every future navigation
  await page.evaluate(OVERLAY).catch(() => {});      // and the document already open
}

/** A page wrapped with cursor-aware, demo-friendly actions. */
export class Actor {
  constructor(page, cfg) {
    this.page = page;
    this.cfg = cfg;
  }

  async goto(path = '/') {
    const url = path.startsWith('http') ? path : this.cfg.baseURL.replace(/\/$/, '') + path;
    await this.page.goto(url, { waitUntil: 'domcontentloaded' });
    await this.settle();
  }

  // Resolve a target (CSS string or Locator) to a single VISIBLE locator. Apps render hidden
  // duplicates (collapsed menus, off-screen rows), so filtering to visible is what stops clicks and
  // waits from landing on the wrong element.
  loc(target) {
    const base = typeof target === 'string' ? this.page.locator(target) : target;
    return base.filter({ visible: true }).first();
  }

  async moveTo(target) {
    const l = this.loc(target);
    await l.waitFor({ state: 'visible', timeout: 15000 });
    await l.scrollIntoViewIfNeeded();                // handles "pushed below the sidebar"
    const b = await l.boundingBox();
    if (b) {
      await this.page.evaluate(([x, y]) => window.__demoMove?.(x, y), [b.x + b.width / 2, b.y + b.height / 2]);
      await this.page.waitForTimeout(550);           // let the cursor glide before acting
    }
    return l;
  }

  async click(target) {
    const l = await this.moveTo(target);
    const b = await l.boundingBox();
    if (b) await this.page.evaluate(([x, y]) => window.__demoRipple?.(x, y), [b.x + b.width / 2, b.y + b.height / 2]);
    await l.click();
    await this.settle();
    return l;
  }

  // Types character by character for a human feel. Never use this for passwords — it is on screen.
  async type(target, text, { delay = 55 } = {}) {
    const l = await this.click(target);
    await l.fill('');
    await l.pressSequentially(text, { delay });
    await this.page.waitForTimeout(250);
    return l;
  }

  async caption(text, hold = 0) {
    await this.page.evaluate((t) => window.__demoCaption?.(t), text);
    if (hold) await this.page.waitForTimeout(hold);
  }

  async wait(ms) { await this.page.waitForTimeout(ms); }

  async settle(ms = 400) {
    await this.page.waitForLoadState('networkidle').catch(() => {});
    await this.page.waitForTimeout(ms);
  }

  // Run a step that may not apply (missing feature, empty instance) without failing the whole render.
  async optional(label, fn) {
    try {
      await fn();
    } catch (error) {
      console.warn(`  · skipped "${label}": ${String(error.message).split('\n')[0]}`);
    }
  }
}
