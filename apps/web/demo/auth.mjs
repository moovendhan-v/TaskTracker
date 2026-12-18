// One-time sign-in that saves the browser session to auth.json; every scene then reuses it, so the
// password is needed only here and is never recorded. This is the robust pattern: scenes don't log
// in (and so can't leak the password on screen), and you can also drop in an auth.json produced any
// other way. Run directly with `node demo/auth.mjs` (add --force to refresh a saved session).
import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { chromium } from '@playwright/test';
import { cfg } from './config.mjs';

export async function ensureAuth(config, { force = false } = {}) {
  if (!force && existsSync(config.authFile)) return config.authFile;
  if (!config.email || !config.password) {
    throw new Error(
      `No saved session and no credentials. Set TASKFLOW_DEMO_EMAIL and TASKFLOW_DEMO_PASSWORD, ` +
        `or place an existing auth.json at ${config.authFile}.`,
    );
  }

  mkdirSync(dirname(config.authFile), { recursive: true });
  const browser = await chromium.launch({ headless: config.headless });
  const context = await browser.newContext({
    ignoreHTTPSErrors: config.ignoreHTTPSErrors,
    viewport: config.viewport,
  });
  const page = await context.newPage();
  try {
    await page.goto(config.baseURL.replace(/\/$/, '') + config.login.path, { waitUntil: 'domcontentloaded' });
    await page.getByLabel(config.login.email).fill(config.email);
    await page.getByLabel(config.login.password).fill(config.password);
    await page.getByRole('button', { name: config.login.submit }).click();
    // Signed in once the URL leaves the sign-in page. Works for a string or URL argument.
    await page.waitForURL(
      (url) => !config.login.stillSignedOut.test((typeof url === 'string' ? new URL(url) : url).pathname),
      { timeout: 20000 },
    );
    await context.storageState({ path: config.authFile });
    console.log('saved session \u2192', config.authFile);
    return config.authFile;
  } finally {
    await context.close();
    await browser.close();
  }
}

// `node demo/auth.mjs [--force]`
if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  ensureAuth(cfg, { force: process.argv.includes('--force') }).catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
