import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { clientIpHeaders, WEB_URL } from './support/stack';

/**
 * E6.3 browser extension, loaded for real into Chromium: connect it to TaskFlow (PKCE approval in
 * a TaskFlow tab), capture console and network on a shop page, report from it, and find the
 * report in TaskFlow with its screenshot and diagnostics.
 *
 * Built first with `pnpm --filter @taskflow/extension build`. The browser's permission prompt
 * can't be clicked by automation, so a copy of the built extension grants its host access up
 * front (in real use, the popup asks for exactly your TaskFlow address).
 */
const BUILT = resolve(import.meta.dirname, '../../extension/dist/chrome');
const SHOP = `${WEB_URL}/__e2e-shop`;
const shot = async (target: Page, name: string) => {
  if (process.env['E2E_SCREENSHOTS']) await target.screenshot({ path: `../../docs/screenshots/v2/${name}.png` });
};

test.describe.configure({ mode: 'serial' });
test.skip(!existsSync(join(BUILT, 'manifest.json')), 'Build the extension first: pnpm --filter @taskflow/extension build');

let context: BrowserContext;
let page: Page;
let extensionId = '';
let workspaceId = '';

test.beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'taskflow-extension-'));
  cpSync(BUILT, dir, { recursive: true });
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as Record<string, unknown>;
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ ...manifest, host_permissions: ['<all_urls>'] }));
  context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'taskflow-profile-')), {
    // Extensions need the full browser (new headless), not the headless shell.
    channel: process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] ? undefined : 'chromium',
    executablePath: process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE'] || undefined,
    headless: true,
    extraHTTPHeaders: clientIpHeaders(),
    viewport: { width: 1280, height: 800 },
    // Screen recording: share this tab without the picker (a person chooses in the browser's prompt).
    args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`, '--auto-accept-this-tab-capture', '--use-fake-ui-for-media-stream'],
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  extensionId = new URL(worker.url()).host;
  // A small shop page with a bug: its checkout logs an error and its API answers 500.
  await context.route(`${SHOP}*`, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><title>Acme shop</title><h1>Cart</h1><label>Coupon <input name="coupon"></label><label>Password <input type="password" name="password"></label>
        <button id="pay">Checkout</button><p id="out"></p>
        <script>document.getElementById('pay').onclick = async () => {
          console.error('Checkout failed: token=sk_live_abcdef1234567890');
          const r = await fetch('/__e2e-shop-api/checkout?session=secret-session', { method: 'POST', body: JSON.stringify({ card: '4242 4242 4242 4242' }) });
          document.getElementById('out').textContent = 'Error ' + r.status;
        };</script>`,
    }),
  );
  await context.route(`${WEB_URL}/__e2e-shop-api/**`, (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"payment service down"}' }));
  page = context.pages()[0] ?? (await context.newPage());
});

test.afterAll(async () => {
  await context?.close();
});

test('signs up and makes a project to report into', async () => {
  await page.goto(`${WEB_URL}/sign-up`);
  await page.getByLabel('Full name').fill('Sam Tester');
  await page.getByLabel('Work email').fill(`ext-${Date.now()}@example.com`);
  await page.getByLabel('Password').fill('correct-horse-42');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Set up your workspace')).toBeVisible();
  await page.waitForLoadState('networkidle');
  const name = page.getByLabel('Name');
  await expect(async () => {
    await name.fill('Acme QA');
    await expect(name).toHaveValue('Acme QA', { timeout: 500 });
  }).toPass();
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page).toHaveURL(/\/w\/[0-9a-f-]+$/);
  workspaceId = /\/w\/([0-9a-f-]+)/.exec(page.url())![1]!;
  await page.getByRole('button', { name: 'New space' }).click();
  await page.getByRole('menuitem', { name: 'Blank space' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('Storefront');
  await page.getByRole('button', { name: 'Create space' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('connects the extension: allow in TaskFlow, and the extension finishes on its own', async () => {
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await popup.setViewportSize({ width: 340, height: 420 });
  await popup.getByLabel('TaskFlow address').fill(WEB_URL);
  await shot(popup, 'e6-extension-connect');
  const approval = context.waitForEvent('page');
  await popup.getByRole('button', { name: 'Connect' }).click();
  await expect(popup.getByText('Allow it in TaskFlow')).toBeVisible();

  const taskflow = await approval;
  await expect(taskflow).toHaveURL(/\/extension\/connect\?challenge=[A-Za-z0-9_-]{43}&name=/);
  const card = taskflow.getByRole('region', { name: 'Connect the browser extension' });
  await expect(card).toContainText('TaskFlow extension (Chrome)');
  await shot(taskflow, 'e6-extension-allow');
  await card.getByRole('button', { name: 'Allow' }).click();
  await expect(card.getByRole('status')).toContainText('Connected');
  await taskflow.close();

  // The popup was polling: it switches to the connected view.
  await expect(popup.getByRole('heading', { name: 'Acme QA' })).toBeVisible({ timeout: 15_000 });
  await expect(popup.locator('body')).toContainText('Sam Tester');
  await popup.close();
});

test('reports from the side panel on the page: capture, pick, area, quote, annotate, record, file, AI prompt', async () => {
  const shop = await context.newPage();
  await shop.goto(SHOP);
  // The toolbar button (or Alt+Shift+B) sends this for the active tab; automation can't click it.
  const extension = await context.newPage();
  await extension.goto(`chrome-extension://${extensionId}/popup.html`);
  const tabId = await extension.evaluate(async (url) => {
    const api = (globalThis as unknown as { chrome: { tabs: { query(q: object): Promise<{ id: number; url?: string }[]> } } }).chrome;
    return (await api.tabs.query({})).find((item) => (item.url ?? '').startsWith(url))!.id;
  }, SHOP);
  const toggle = () =>
    extension.evaluate(
      (message) => (globalThis as unknown as { chrome: { runtime: { sendMessage(m: object): Promise<unknown> } } }).chrome.runtime.sendMessage(message),
      { type: 'togglePanel', tabId },
    );
  await shop.bringToFront();
  expect(await toggle()).toEqual({ ok: true });

  // The panel: an extension page in a frame at the right of the shop page.
  await expect.poll(() => shop.frames().some((frame) => frame.url().includes('/panel.html'))).toBe(true);
  const panel = shop.frames().find((frame) => frame.url().includes('/panel.html'))!;
  await expect(panel.getByRole('heading', { name: 'Capture' }).or(panel.getByText('Report a bug')).first()).toBeVisible();
  await expect(panel.getByLabel('Project')).toHaveValue(/.+/);

  // The bug happens while the panel is open (capturing started with it).
  await shop.getByLabel('Coupon').fill('SPRING10');
  await shop.getByLabel('Password').fill('hunter2-secret');
  await shop.getByRole('button', { name: 'Checkout' }).click();
  await expect(shop.getByText('Error 500')).toBeVisible();
  await expect(panel.getByText('1 error', { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(panel.getByText('1 failed request', { exact: true })).toBeVisible();
  await shop.emulateMedia({ colorScheme: 'dark' });
  await shot(shop, 'e6-extension-panel-open');
  await shop.emulateMedia({ colorScheme: 'light' });

  // Point at the broken element: the panel steps aside, the click picks instead of reaching the page.
  await panel.getByRole('button', { name: 'Pick element' }).click();
  await expect(shop.getByText('Click the element with the problem')).toBeVisible();
  await shop.getByRole('button', { name: 'Checkout' }).click();
  await expect(panel.getByRole('listitem').filter({ hasText: '#pay' })).toBeVisible();
  await expect(panel.getByLabel('Title')).toHaveValue('Problem with “Checkout”');

  // Drag over an area of the page.
  await panel.getByRole('button', { name: 'Select area' }).click();
  await expect(shop.getByText('Drag over the area with the problem')).toBeVisible();
  await shop.mouse.move(20, 20);
  await shop.mouse.down();
  await shop.mouse.move(320, 160, { steps: 6 });
  await shop.mouse.up();
  await expect(panel.getByRole('img', { name: /^Area \d+$/ })).toBeVisible();

  // Quote text selected on the page.
  await shop.evaluate(() => {
    const range = document.createRange();
    range.selectNodeContents(document.querySelector('#out')!);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
  });
  await panel.getByRole('button', { name: 'Quote selection' }).click();
  await expect(panel.getByRole('listitem').filter({ hasText: '“Error 500”' })).toBeVisible();

  // Mark up the element screenshot: the panel covers the page while annotating.
  await panel.getByRole('listitem').filter({ hasText: 'Element' }).getByRole('button', { name: 'Annotate' }).click();
  const canvas = panel.getByLabel('Screenshot (draw on it to point at the problem)');
  await expect(canvas).toBeVisible();
  const box = (await canvas.boundingBox())!;
  await shop.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await shop.mouse.down();
  await shop.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2, { steps: 5 });
  await shop.mouse.up();
  await shot(shop, 'e6-extension-annotate');
  await panel.getByRole('button', { name: 'Done' }).click();
  await expect(panel.getByRole('listitem').filter({ hasText: 'Element' })).toContainText('2 marks');

  // Record the screen: the panel shrinks to a bar whose Stop button works.
  await panel.getByRole('button', { name: 'Record screen' }).click();
  const stop = panel.getByRole('button', { name: 'Stop recording' });
  await expect(stop).toBeVisible({ timeout: 10_000 });
  await expect(panel.getByRole('status', { name: 'Recording' })).toContainText(/0:0[1-9] \/ 1:00/, { timeout: 5_000 });
  // While recording: a screenshot, and drawing on the page (the marks are in the video).
  await panel.getByRole('button', { name: 'Take a screenshot while recording' }).click();
  await expect(panel.getByRole('status', { name: 'Recording' })).toContainText(/\d+ screenshots?/);
  await panel.getByRole('button', { name: 'Draw on the page' }).click();
  await expect(shop.getByText('Drawing on the page')).toBeVisible();
  await shop.mouse.move(200, 300);
  await shop.mouse.down();
  await shop.mouse.move(420, 360, { steps: 6 });
  await shop.mouse.up();
  // The bar moves by its grip (the left edge of the bar).
  const bar = (await (await panel.frameElement()).boundingBox())!;
  await shop.mouse.move(bar.x - 9, bar.y + bar.height / 2);
  await shop.mouse.down();
  await shop.mouse.move(bar.x - 309, bar.y - 200, { steps: 8 });
  await shop.mouse.up();
  const moved = (await (await panel.frameElement()).boundingBox())!;
  expect(moved.x).toBeLessThan(bar.x - 200);
  expect(moved.y).toBeLessThan(bar.y - 100);
  await shot(shop, 'e6-extension-recording');
  await stop.click();
  await expect(panel.getByRole('listitem').filter({ hasText: 'Screen recording' })).toBeVisible({ timeout: 10_000 });
  await expect(shop.getByText('Drawing on the page')).toHaveCount(0);

  // The toolbar button, pressed while recording, stops it (and keeps the panel and the video).
  await panel.getByRole('button', { name: 'Record screen' }).click();
  await expect(panel.getByRole('button', { name: 'Stop recording' })).toBeVisible({ timeout: 10_000 });
  await expect(panel.getByRole('status', { name: 'Recording' })).toContainText(/0:0[1-9] \/ 1:00/, { timeout: 5_000 });
  expect(await toggle()).toEqual({ ok: true });
  await expect(panel.getByRole('listitem').filter({ hasText: 'Screen recording' })).toBeVisible({ timeout: 10_000 });
  await expect(panel.getByRole('button', { name: 'Record screen' })).toBeVisible();

  // Fill in the report and file it.
  await panel.getByLabel('Title').fill('Checkout fails with a 500');
  await panel.getByLabel('Description').fill('Paying with a coupon shows “Error 500” under the button.');
  await panel.getByLabel('Severity').selectOption('P1');
  await panel.getByText('Expected, actual and steps').click();
  await panel.getByLabel('Expected result').fill('The order is placed');
  await shot(shop, 'e6-extension-panel');
  await panel.getByRole('button', { name: 'File report' }).click();
  await expect(panel.getByText(/^Filed #\d+$/)).toBeVisible({ timeout: 30_000 });
  await expect(panel.getByText(/didn’t upload/)).toHaveCount(0);
  // The brief for an AI assistant, straight away.
  const prompt = panel.getByTestId('ai-prompt');
  await expect(prompt).toContainText('# Fix bug #', { timeout: 10_000 });
  await expect(prompt).toContainText('payment service down');
  await expect(prompt).toContainText('POST');
  await expect(prompt).not.toContainText('sk_live_abcdef1234567890');
  await shot(shop, 'e6-extension-filed');

  // In TaskFlow: from the extension, with the files and the redacted diagnostics.
  const graphql = async <T,>(query: string, variables: object): Promise<T> => {
    const response = await page.request.post(`${WEB_URL}/api/graphql`, { data: { query, variables }, headers: { Origin: WEB_URL } });
    return ((await response.json()) as { data: T }).data;
  };
  const { spaces } = await graphql<{ spaces: { id: string }[] }>('query($w: ID!) { spaces(workspaceId: $w) { id } }', { w: workspaceId });
  const { bugs } = await graphql<{ bugs: { taskId: string; title: string; source: string; severity: string; consoleErrors: number; failedRequests: number; pageUrl: string; steps: { text: string }[] }[] }>(
    'query($w: ID!, $s: ID!) { bugs(workspaceId: $w, spaceId: $s) { taskId title source severity consoleErrors failedRequests pageUrl steps { text } } }',
    { w: workspaceId, s: spaces[0]!.id },
  );
  expect(bugs).toEqual([expect.objectContaining({ title: 'Checkout fails with a 500', source: 'extension', severity: 'P1', consoleErrors: 1, failedRequests: 1 })]);
  const bug = bugs[0]!;
  expect(bug.steps.map((step) => step.text)).toEqual(expect.arrayContaining(['Type “SPRING10” into “Coupon”', 'Fill in “Password”', 'Click “Checkout”', 'Look at “Checkout” (#pay)']));
  const { bugCapture } = await graphql<{ bugCapture: string }>('query($w: ID!, $t: ID!) { bugCapture(workspaceId: $w, taskId: $t) }', { w: workspaceId, t: bug.taskId });
  for (const secret of ['sk_live_abcdef1234567890', 'secret-session', 'hunter2-secret', '4242 4242 4242 4242']) expect(bugCapture).not.toContain(secret);
  expect(bugCapture).toContain('payment service down');
  const { task } = await graphql<{ task: { description: string } }>('query($w: ID!, $t: ID!) { task(workspaceId: $w, taskId: $t) { description } }', { w: workspaceId, t: bug.taskId });
  expect(task.description).toContain('Paying with a coupon shows “Error 500” under the button.');
  expect(task.description).toContain('> Error 500');
  const { taskAttachments } = await graphql<{ taskAttachments: { fileName: string; isImage: boolean; url: string }[] }>('query($w: ID!, $t: ID!) { taskAttachments(workspaceId: $w, taskId: $t) { fileName isImage url } }', { w: workspaceId, t: bug.taskId });
  const names = taskAttachments.map((file) => file.fileName);
  expect(names).toEqual(expect.arrayContaining([expect.stringMatching(/^element-.*\.png$/), expect.stringMatching(/^area-.*\.png$/), expect.stringMatching(/^recording-.*\.(webm|mp4)$/), expect.stringMatching(/^session-replay-.*\.rrweb\.json$/)]));
  // The session replay (rrweb): starts at a full snapshot of the shop page, and nothing typed is in it.
  const replayFile = taskAttachments.find((file) => file.fileName.endsWith('.rrweb.json'))!;
  const replayText = await (await page.request.get(`${WEB_URL}${replayFile.url}`)).text();
  const events = JSON.parse(replayText) as { type: number }[];
  expect(events.some((event) => event.type === 2)).toBe(true);
  expect(replayText).toContain('Acme shop');
  for (const typed of ['hunter2-secret', 'SPRING10']) expect(replayText).not.toContain(typed);
  // The AI brief over GraphQL (what MCP agents call as the bugFixContext tool).
  const { bugFixContext } = await graphql<{ bugFixContext: string }>('query($w: ID!, $t: ID!) { bugFixContext(workspaceId: $w, taskId: $t) }', { w: workspaceId, t: bug.taskId });
  expect(bugFixContext).toContain('## Failed requests (1)');
  expect(bugFixContext).toMatch(/recording-.*\.(webm|mp4)/);

  // Seen again: a similar title offers the existing report; "Add to" puts the new evidence on it.
  await panel.getByRole('button', { name: 'Report another' }).click();
  await expect(panel.getByRole('button', { name: 'Screenshot' })).toBeVisible();
  await panel.getByRole('button', { name: 'Screenshot' }).click();
  await expect(panel.getByRole('img', { name: /^Screenshot \d+$/ })).toBeVisible();
  await panel.getByLabel('Title').fill('Checkout fails');
  await panel.getByLabel('Description').fill('Still failing on the second try.');
  const similar = panel.getByRole('region', { name: 'Similar reports' });
  await expect(similar).toContainText('Checkout fails with a 500');
  await shot(shop, 'e6-extension-similar');
  await similar.getByRole('button', { name: /^Add to #\d+$/ }).click();
  await expect(panel.getByText(/^Added to #\d+$/)).toBeVisible({ timeout: 20_000 });
  const { comments } = await graphql<{ comments: { body: string }[] }>('query($w: ID!, $t: ID!) { comments(workspaceId: $w, taskId: $t) { body } }', { w: workspaceId, t: bug.taskId });
  expect(comments.map((comment) => comment.body).join('\n')).toContain('Still failing on the second try.');
  const after = await graphql<{ taskAttachments: { fileName: string }[] }>('query($w: ID!, $t: ID!) { taskAttachments(workspaceId: $w, taskId: $t) { fileName } }', { w: workspaceId, t: bug.taskId });
  expect(after.taskAttachments.length).toBeGreaterThan(taskAttachments.length);
  expect((await graphql<{ bugs: unknown[] }>('query($w: ID!, $s: ID!) { bugs(workspaceId: $w, spaceId: $s) { taskId } }', { w: workspaceId, s: spaces[0]!.id })).bugs).toHaveLength(1);

  // The button toggles: a second press closes the panel.
  await toggle();
  await expect.poll(() => shop.frames().some((frame) => frame.url().includes('/panel.html'))).toBe(false);
  await shop.close();
  await extension.close();
});

test('lists the connection under Security, and Disconnect stops it at once', async () => {
  await page.bringToFront();
  await page.goto(`${WEB_URL}/w/${workspaceId}/security`);
  const card = page.getByRole('region', { name: 'Browser extension' });
  await expect(card.getByRole('list', { name: 'Connected extensions' })).toContainText('TaskFlow extension (Chrome)');
  await card.getByRole('button', { name: 'Disconnect' }).click();
  await expect(card).toContainText('No extension is connected');

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(popup.getByText('This connection was disconnected or expired')).toBeVisible();
});

test('serves the latest extension for the browser asking', async () => {
  const firefox = 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0';
  const chrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36';
  const latest = async (userAgent: string, query = '') => {
    const response = await page.request.get(`${WEB_URL}/downloads/extension/latest${query}`, { headers: { 'User-Agent': userAgent }, maxRedirects: 0 });
    return { status: response.status(), location: response.headers()['location'] ?? '' };
  };
  expect(await latest(firefox)).toEqual({ status: 302, location: '/downloads/extension/taskflow-extension-firefox.zip' });
  expect(await latest(chrome)).toEqual({ status: 302, location: '/downloads/extension/taskflow-extension-chrome.zip' });
  expect((await latest(chrome, '?browser=firefox')).location).toBe('/downloads/extension/taskflow-extension-firefox.zip');

  const zip = await page.request.get(`${WEB_URL}/downloads/extension/latest`, { headers: { 'User-Agent': firefox } });
  expect(zip.headers()['content-type']).toBe('application/zip');
  const bytes = await zip.body();
  expect(bytes.subarray(0, 2).toString()).toBe('PK');
  expect(bytes.includes(Buffer.from('manifest.json'))).toBe(true);
  const info = (await (await page.request.get(`${WEB_URL}/downloads/extension/latest.json`)).json()) as { version: string; files: Record<string, string> };
  expect(info.files).toEqual({ chrome: `taskflow-extension-chrome-${info.version}.zip`, firefox: `taskflow-extension-firefox-${info.version}.zip` });

  await page.goto(`${WEB_URL}/w/${workspaceId}/security`);
  const download = page.getByTestId('extension-download');
  await expect(download.getByRole('link', { name: 'Download for Chrome' })).toHaveAttribute('href', '/downloads/extension/latest?browser=chrome');
  await expect(download).toContainText(`Version ${info.version}`);
  if (process.env['E2E_SCREENSHOTS']) await page.getByRole('region', { name: 'Browser extension' }).screenshot({ path: '../../docs/screenshots/v2/e6-extension-download.png' });
});
