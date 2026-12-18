// Browser + per-scene context lifecycle. Each scene gets its own context so it produces exactly one
// video clip ("take"): Playwright writes the .webm only when the context closes.
import { existsSync, mkdirSync, readdirSync, renameSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { Actor, installOverlay } from './cursor.mjs';

export async function launch(cfg) {
  return chromium.launch({ headless: cfg.headless, slowMo: cfg.slowMo });
}

/** Open a fresh context for one scene, reusing the saved session so it starts signed in. */
export async function openScene(browser, cfg) {
  mkdirSync(cfg.takesDir, { recursive: true });
  const context = await browser.newContext({
    viewport: cfg.viewport,
    deviceScaleFactor: cfg.deviceScaleFactor,
    ignoreHTTPSErrors: cfg.ignoreHTTPSErrors,
    recordVideo: { dir: cfg.takesDir, size: cfg.viewport },
    storageState: existsSync(cfg.authFile) ? cfg.authFile : undefined,
  });
  const page = await context.newPage();
  await installOverlay(page);
  return { context, page, actor: new Actor(page, cfg) };
}

/** Close the context (which flushes the video) and give the clip an ordered, readable name. */
export async function closeScene({ context, page }, cfg, orderedName) {
  const video = page.video();
  await context.close();
  const dest = resolve(cfg.takesDir, `${orderedName}.webm`);
  const src = video ? await video.path() : newestWebm(cfg.takesDir);
  if (src && existsSync(src)) {
    renameSync(src, dest);
    return dest;
  }
  return null;
}

function newestWebm(dir) {
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.webm'))
    .map((f) => resolve(dir, f))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  return files[0];
}
