import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test, type BrowserContext, type Frame, type Locator, type Page } from '@playwright/test';
import { API_DIR, apiEnv, LIVEKIT_BINARY } from './support/stack';

/**
 * One person's first day in TaskFlow, end to end in a real browser: sign-up,
 * workspace setup, tasks, live updates, sprints, docs, HR, roles, the audit
 * log, the platform admin console and the inbox. Steps share one page and run in order.
 */
test.describe.configure({ mode: 'serial' });

const run = randomUUID().slice(0, 8);
const email = `dana+${run}@example.com`;
let context: BrowserContext;
let page: Page;
const consoleErrors: string[] = [];
const SANDBOX_REFUSAL = /^Blocked script execution in '[^']*' because the document's frame is sandboxed and the 'allow-scripts' permission is not set\.$/;
/** The GitHub webhook the journey connects, for playing GitHub later on. */
const github = { url: '', secret: '' };

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext();
  page = await context.newPage();
  page.on('console', (message) => {
    // The session replay plays in a frame sandboxed without allow-scripts, and Chrome reports each
    // script it refuses there (the test's own probes into the frame included): the sandbox working,
    // not a page error. Exactly that message; every other error still fails the run.
    if (message.type() === 'error' && !SANDBOX_REFUSAL.test(message.text())) consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => consoleErrors.push(error.message));
});

test.afterAll(async () => {
  await context.close();
});

/** Saves a screenshot for the docs when E2E_SCREENSHOTS is set (docs/screenshots/v2/<name>.png). */
async function shot(name: string, locator?: Locator): Promise<void> {
  if (!process.env['E2E_SCREENSHOTS']) return;
  await page.waitForTimeout(300);
  const path = `../../docs/screenshots/v2/${name}.png`;
  if (locator) await locator.screenshot({ path });
  else await page.screenshot({ path });
}

/**
 * Puts two inbox items in Dana's inbox from a teammate, straight into the test database (the
 * journey has one person, and nobody is notified about their own actions).
 */
function seedInbox(): void {
  const script = `
    const { Client } = require('pg');
    (async () => {
      const db = new Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
      await db.connect();
      await db.query('BEGIN');
      await db.query("SELECT set_config('app.scope', 'platform', true)");
      const { rows: [dana] } = await db.query('SELECT id FROM "user" WHERE email = $1', [process.argv[1]]);
      const { rows: [jordan] } = await db.query(
        'INSERT INTO "user" (id, name, email, "emailVerified") VALUES (gen_random_uuid()::text, $1, $2, true) RETURNING id',
        ['Jordan Patel', 'jordan+' + Date.now() + '@example.com'],
      );
      const { rows: [task] } = await db.query("SELECT t.id, t.workspace_id FROM task t WHERE t.title = 'Write release notes' ORDER BY t.created_at DESC LIMIT 1");
      const insert = 'INSERT INTO notification (workspace_id, recipient_id, actor_id, kind, entity_type, entity_id, task_id, subject, excerpt) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)';
      await db.query(insert, [task.workspace_id, dana.id, jordan.id, 'task_commented', 'comment', task.id, task.id, 'Write release notes', 'The changelog draft is in the doc']);
      await db.query(insert, [task.workspace_id, dana.id, jordan.id, 'comment_mention', 'comment', task.id, task.id, 'Write release notes', '@Dana Reyes can you check the numbers before Friday?']);
      await db.query('COMMIT');
      await db.end();
    })().catch((error) => { console.error(error.message); process.exit(1); });`;
  execFileSync('node', ['-e', script, email], { cwd: API_DIR, env: apiEnv() });
}

test('redirects to sign-in when signed out', async () => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/sign-in$/);
});

test('validates the sign-up form in the browser', async () => {
  await page.goto('/sign-up');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Enter your name')).toBeVisible();
});

test('signs up and lands on onboarding', async () => {
  await page.getByLabel('Full name').fill('Dana Reyes');
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel('Password').fill('correct-horse-42');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
});

test('creates a workspace, a space and a list', async () => {
  // Right after sign-up the app is still loading (session, form rules); let it settle so the
  // field isn't replaced under the typing (this flaked on a cold dev server).
  await expect(page.getByText('Set up your workspace')).toBeVisible();
  await page.waitForLoadState('networkidle');
  const name = page.getByLabel('Name');
  await expect(async () => {
    await name.fill('Northwind Studio');
    await expect(name).toHaveValue('Northwind Studio', { timeout: 500 });
  }).toPass();
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page).toHaveURL(/\/w\/[0-9a-f-]+$/);
  await expect(page.getByText('Create your first space')).toBeVisible();
  // New accounts are asked to confirm their email; invites only reach confirmed addresses.
  await expect(page.getByRole('status').filter({ hasText: 'Confirm your email' })).toBeVisible();

  await page.getByRole('button', { name: 'New space' }).click();
  await page.getByRole('menuitem', { name: 'Blank space' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('Product');
  await page.getByRole('button', { name: 'Create space' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  const nav = page.getByRole('complementary', { name: 'Workspace navigation' });
  await expect(nav.getByText('Product')).toBeVisible();

  await nav.getByText('Product').hover();
  await page.getByRole('button', { name: 'Add to Product' }).click();
  await page.getByRole('menuitem', { name: 'List' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('Launch plan');
  await page.getByRole('button', { name: 'Create list' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await nav.getByRole('link', { name: 'Launch plan' }).click();
  await expect(page).toHaveURL(/\/p\/[0-9a-f-]+\/list\?list=/);
});

test('quick-adds tasks and changes status from the list', async () => {
  await page.getByRole('button', { name: 'Add task' }).first().click();
  for (const title of ['Write release notes', 'Fix sign-in bug', 'Design onboarding emails']) {
    await page.getByLabel('New task name').fill(title);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: title })).toBeVisible();
  }
  await page.keyboard.press('Escape');

  const row = page.locator('div.group', { has: page.getByRole('button', { name: 'Fix sign-in bug' }) });
  await row.getByRole('button', { name: /Status:/ }).first().click();
  await page.getByRole('menuitem', { name: 'In progress' }).click();
  await expect(page.locator('section', { hasText: 'In progress' }).getByRole('button', { name: 'Fix sign-in bug' })).toBeVisible();
});

test('filters tasks by search', async () => {
  await page.getByLabel('Search tasks').fill('release');
  await expect(page.getByRole('button', { name: 'Design onboarding emails' })).toBeHidden();
  await page.getByLabel('Search tasks').fill('');
  await expect(page.getByRole('button', { name: 'Design onboarding emails' })).toBeVisible();
});

test('changes several tasks at once from the bulk bar', async () => {
  const titles = ['Fix sign-in bug', 'Design onboarding emails'];
  const bar = page.getByRole('toolbar', { name: 'Selected tasks' });
  const priorityOf = (title: string) => page.locator('div.group', { has: page.getByRole('button', { name: title, exact: true }) }).getByRole('button', { name: /^Priority:/ });
  const setPriority = async (label: string, { toast }: { toast: boolean }) => {
    for (const title of titles) await page.getByRole('checkbox', { name: `Select ${title}` }).check();
    await expect(bar).toContainText('2 selected');
    await bar.getByRole('button', { name: 'Priority' }).click();
    await page.getByRole('menuitem', { name: label }).click();
    // One request for both tasks; the selection clears when every task changed. (The toast is
    // checked once: the first one can still be showing when the second edit lands.)
    if (toast) await expect(page.getByText('Updated 2 tasks')).toBeVisible();
    await expect(bar).toBeHidden();
  };
  await setPriority('Urgent', { toast: true });
  for (const title of titles) await expect(priorityOf(title)).toHaveAccessibleName('Priority: Urgent');
  await setPriority('No priority', { toast: false });
  for (const title of titles) await expect(priorityOf(title)).toHaveAccessibleName('Priority: No priority');
});

test('shows changes made in another tab without reloading', async () => {
  await expect(page.getByRole('status').filter({ hasText: 'Live' })).toBeVisible();
  const otherTab = await context.newPage();
  await otherTab.goto(page.url());
  await otherTab.getByRole('button', { name: 'Add task' }).first().click();
  await otherTab.getByLabel('New task name').fill('Book the launch venue');
  await otherTab.keyboard.press('Enter');
  await expect(otherTab.getByRole('button', { name: 'Book the launch venue' })).toBeVisible();
  await otherTab.close();
  await expect(page.getByRole('button', { name: 'Book the launch venue' })).toBeVisible();
});

test('steps through the list from the task preview with j / k and the arrows', async () => {
  await page.getByRole('button', { name: 'Write release notes', exact: true }).click();
  const first = page.getByRole('dialog', { name: 'Write release notes' });
  await expect(first).toBeVisible();
  const position = first.getByText(/^\d+ of 4$/);
  await expect(position).toBeVisible();
  const where = Number((await position.textContent())!.split(' ')[0]);
  await shot('c2-task-stepper', first.locator('header'));

  // Next from the keyboard opens the next row's task; previous comes back.
  const step = where < 4 ? { key: 'j', button: 'Next task', back: 'k' } : { key: 'k', button: 'Previous task', back: 'j' };
  const url = page.url();
  await page.keyboard.press(step.key);
  await expect(page).not.toHaveURL(url);
  await expect(page.getByRole('dialog', { name: 'Write release notes' })).toHaveCount(0);
  await expect(page.getByRole('dialog').getByText(new RegExp(`^${where + (step.key === 'j' ? 1 : -1)} of 4$`))).toBeVisible();
  await page.keyboard.press(step.back === 'k' ? 'ArrowUp' : 'ArrowDown');
  await expect(page.getByRole('dialog', { name: 'Write release notes' })).toBeVisible();
  // And with the buttons.
  await page.getByRole('dialog').getByRole('button', { name: step.button }).click();
  await expect(page.getByRole('dialog', { name: 'Write release notes' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page).not.toHaveURL(/task=/);
});

test('adds custom fields to the project and fills them in on a task', async () => {
  await page.getByRole('navigation', { name: 'Project views' }).getByRole('button', { name: 'More views and tools' }).click();
  await page.getByRole('menuitem', { name: /^Settings/ }).click();
  const addField = async (name: string, type?: string, options: string[] = []) => {
    await page.getByRole('button', { name: 'Add field' }).click();
    const dialog = page.getByRole('dialog', { name: 'New field' });
    await dialog.getByLabel('Name').fill(name);
    if (type) {
      await dialog.getByLabel('Type').click();
      await page.getByRole('option', { name: type, exact: true }).click();
    }
    for (const option of options) {
      await dialog.getByLabel('New option').fill(option);
      await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    }
    await dialog.getByRole('button', { name: 'Create field' }).click();
    await expect(dialog).toBeHidden();
  };
  await addField('Customer');
  await addField('Effort', 'Dropdown', ['Small', 'Large']);

  await page.getByRole('navigation', { name: 'Project views' }).getByRole('link', { name: 'List', exact: true }).click();
  await page.getByRole('button', { name: 'Write release notes', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Write release notes' });
  await panel.getByLabel('Customer', { exact: true }).fill('Acme Corp');
  await panel.getByLabel('Customer', { exact: true }).press('Enter');
  await panel.getByLabel('Effort', { exact: true }).click();
  await page.getByRole('option', { name: 'Large' }).click();
  await expect(panel.getByLabel('Effort', { exact: true })).toHaveText('Large');
  await shot('c2-custom-fields', panel.locator('dl').first());

  // Saved: they're still there after a reload.
  await page.reload();
  const reopened = page.getByRole('dialog', { name: 'Write release notes' });
  await expect(reopened.getByLabel('Customer', { exact: true })).toHaveValue('Acme Corp');
  await expect(reopened.getByLabel('Effort', { exact: true })).toHaveText('Large');
  await page.keyboard.press('Escape');
  await expect(page).not.toHaveURL(/task=/);
});

test('edits a task and renders comments as text, never HTML', async () => {
  await page.getByRole('button', { name: 'Write release notes', exact: true }).click();
  await expect(page).toHaveURL(/task=/);
  const panel = page.getByRole('dialog');
  await panel.getByRole('button', { name: 'Description' }).click();
  await panel.getByRole('textbox', { name: 'Description' }).fill('Summarise the changes for customers.');
  await panel.getByLabel('Task title').click();
  await panel.getByRole('button', { name: /Priority:/ }).click();
  await page.getByRole('menuitem', { name: 'High' }).click();

  const comment = '<script>alert(1)</script> drafting now';
  await panel.getByLabel('New comment').fill(comment);
  await panel.getByRole('button', { name: 'Comment' }).click();
  await expect(panel.getByRole('listitem').filter({ hasText: comment })).toBeVisible();
  await expect(panel.getByLabel('New comment')).toHaveValue('');
  expect(await page.locator('ol script').count()).toBe(0);

  // @mentions: typing @ suggests teammates, and the comment shows the name.
  const box = panel.getByLabel('New comment');
  await box.click();
  await box.pressSequentially('Thanks @Dan');
  await expect(panel.getByRole('listbox', { name: 'People' })).toBeVisible();
  await shot('c6-mention-suggestions', panel);
  await panel.getByRole('listbox', { name: 'People' }).getByRole('option', { name: 'Dana Reyes' }).click();
  await box.pressSequentially('for checking');
  await panel.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(panel.getByRole('listitem').filter({ hasText: 'Thanks @Dana Reyes for checking' })).toBeVisible();
  await shot('c6-comment-mention', panel.getByRole('listitem').filter({ hasText: 'Thanks @Dana Reyes for checking' }));

  // Attach an image: it's uploaded, checked, and shown on the task.
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await panel.getByLabel('Attach files to this task').setInputFiles({ name: 'release.png', mimeType: 'image/png', buffer: png });
  const thumbnail = panel.getByRole('img', { name: 'release.png' });
  await expect(thumbnail).toBeVisible();
  await expect.poll(() => thumbnail.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBe(1);

  // A checklist: steps added in order, ticked off, and the progress shown.
  const newStep = panel.getByLabel('New step');
  for (const step of ['Draft the notes', 'Get a review', 'Publish']) {
    await newStep.fill(step);
    await newStep.press('Enter');
    await expect(panel.getByRole('list', { name: 'Steps' }).getByText(step)).toBeVisible();
  }
  await panel.getByRole('checkbox', { name: 'Tick “Draft the notes”' }).click();
  await expect(panel.getByLabel('1 of 3 steps done')).toBeVisible();
  await panel.getByRole('button', { name: 'Move “Publish” up' }).click();
  await expect(panel.getByRole('list', { name: 'Steps' }).getByRole('listitem').nth(1)).toContainText('Publish');
  await shot('c2-checklist', panel.getByRole('list', { name: 'Steps' }).locator('xpath=ancestor::section[1]'));

  await page.keyboard.press('Escape');
  await expect(page).not.toHaveURL(/task=/);
});

test('drags a card to Done on the board, and it stays there after reload', async () => {
  // Five status columns need a wide screen to all be in view; narrower ones scroll sideways.
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.getByRole('navigation', { name: 'Project views' }).getByRole('link', { name: 'Board', exact: true }).click();
  // Show closed tasks first. Otherwise the refetch after the drop hides the card as soon as it lands in Done,
  // and the check below races that refetch.
  const showClosed = page.getByRole('button', { name: 'Show closed' });
  await showClosed.click();
  await expect(showClosed).toHaveAttribute('aria-pressed', 'true');
  const done = page.getByRole('region', { name: 'Done' });
  await page.locator('article', { hasText: 'Design onboarding emails' }).dragTo(done);
  await expect(done.locator('article', { hasText: 'Design onboarding emails' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('region', { name: 'Done' }).locator('article', { hasText: 'Design onboarding emails' })).toBeVisible();
  // Closed tasks are hidden until "Show closed" is on.
  await page.getByRole('button', { name: 'Show closed' }).click();
  await expect(page.locator('article', { hasText: 'Design onboarding emails' })).toBeHidden();
});

test('limits work in progress per column, and splits the board into swimlanes', async () => {
  // A limit of 1 on "In progress", set in the project's status settings.
  await page.getByRole('navigation', { name: 'Project views' }).getByRole('button', { name: 'More views and tools' }).click();
  await page.getByRole('menuitem', { name: /^Settings/ }).click();
  const limit = page.getByLabel('Board limit for In progress');
  await limit.fill('1');
  await limit.press('Enter');
  await expect(limit).toHaveValue('1');

  await page.getByRole('navigation', { name: 'Project views' }).getByRole('link', { name: 'Board', exact: true }).click();
  const inProgress = page.getByRole('region', { name: 'In progress', exact: true });
  await expect(inProgress.getByLabel(/^1 of a limit of 1, at the limit$/)).toBeVisible();

  // Swimlanes by priority: one row per priority in use, collapsible.
  await page.getByLabel('Swimlanes').click();
  await page.getByRole('option', { name: 'Priority' }).click();
  const lane = page.getByRole('region', { name: 'Swimlane No priority' });
  await expect(lane).toBeVisible();
  await expect(lane.getByRole('region', { name: 'In progress, No priority' })).toContainText('Fix sign-in bug');
  await shot('c1-board-swimlanes');
  await lane.getByRole('button', { name: /^No priority/ }).click();
  await expect(lane.getByRole('button', { name: /^No priority/ })).toHaveAttribute('aria-expanded', 'false');
  await expect(lane.getByRole('region', { name: 'In progress, No priority' })).toHaveCount(0);
  await lane.getByRole('button', { name: /^No priority/ }).click();

  // Remembered for this project; back to one row for the rest of the journey.
  await page.reload();
  await expect(page.getByRole('region', { name: 'Swimlane No priority' })).toBeVisible();
  await page.getByLabel('Swimlanes').click();
  await page.getByRole('option', { name: 'None' }).click();
  await expect(page.getByRole('region', { name: 'Swimlane No priority' })).toHaveCount(0);
});

test('shows the project as a table and a month calendar', async () => {
  // Due dates for a few tasks, set through the API as the signed-in user (dates later this month or next; none overdue,
  // so the overdue automations later in the journey have nothing to act on).
  const workspaceId = /\/w\/([0-9a-f-]+)/.exec(page.url())![1];
  const gql = async <T,>(query: string, variables: Record<string, unknown>): Promise<T> => {
    const response = await page.request.post('/api/graphql', { data: { query, variables }, headers: { origin: new URL(page.url()).origin } });
    const body = (await response.json()) as { data: T; errors?: unknown[] };
    expect(body.errors).toBeUndefined();
    return body.data;
  };
  const { searchTasks } = await gql<{ searchTasks: { items: { id: string; title: string }[] } }>('query($w: ID!) { searchTasks(workspaceId: $w, query: { pageSize: 50 }) { items { id title } } }', { w: workspaceId });
  const inDays = (days: number) => new Date(Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate() + days)).toISOString();
  for (const [title, days] of [['Write release notes', 2], ['Design onboarding emails', 2], ['Book the launch venue', 5]] as const) {
    const task = searchTasks.items.find((item) => item.title === title)!;
    await gql('mutation($w: ID!, $t: ID!, $input: UpdateTaskInput!) { updateTask(workspaceId: $w, taskId: $t, input: $input) { id } }', { w: workspaceId, t: task.id, input: { dueDate: inDays(days) } });
  }
  // Changed behind the page's back: load afresh rather than wait on live updates.
  await page.reload();

  const views = page.getByRole('navigation', { name: 'Project views' });
  await views.getByRole('link', { name: 'Table', exact: true }).click();
  await expect(page.getByRole('columnheader', { name: /Due date/ })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'Write release notes' })).toBeVisible();
  await shot('c1-table');

  await views.getByRole('link', { name: 'Calendar', exact: true }).click();
  const month = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(new Date());
  await expect(page.getByRole('heading', { name: month })).toBeVisible();
  // Days near the end of the month may land in the next one.
  if (new Date(inDays(5)).getUTCMonth() !== new Date().getMonth()) await page.getByRole('button', { name: 'Next month' }).click();
  await expect(page.getByRole('button', { name: /Book the launch venue/ })).toBeVisible();
  // Tasks without a date can't sit on a day, so the calendar says how many there are.
  await expect(page.getByText(/\d+ tasks? (has|have) no date/)).toBeVisible();
  await shot('c1-calendar');
  await views.getByRole('link', { name: 'Board', exact: true }).click();
});

test('adds a named dashboard to the project page', async () => {
  await page.getByRole('navigation', { name: 'Project views' }).getByRole('button', { name: 'More views and tools' }).click();
  await page.getByRole('menuitem', { name: /^Dashboard/ }).click();
  const tabs = page.getByRole('navigation', { name: 'Dashboards' });
  await expect(tabs.getByRole('button', { name: 'Overview' })).toHaveAttribute('aria-current', 'page');
  // Projects have no My work tab; that's Home's.
  await expect(tabs.getByRole('button', { name: 'My work' })).toHaveCount(0);

  await page.getByRole('button', { name: 'New dashboard' }).click();
  const dialog = page.getByRole('dialog', { name: 'New dashboard' });
  await dialog.getByLabel('Dashboard name').fill('Delivery health');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(tabs.getByText('Delivery health')).toBeVisible();
  await expect(page.getByText('Private: only you can see this dashboard.')).toBeVisible();
  await shot('c4-project-dashboard');
  // Its range is saved with it (the owner's choice), and the overview remembers its own.
  const period = page.getByRole('radiogroup', { name: 'Period' });
  await period.getByRole('radio', { name: 'Last 30 days' }).click();
  await expect(page.getByText(/saved with this dashboard/)).toBeVisible();
  await tabs.getByRole('button', { name: 'Overview' }).click();
  await period.getByRole('radio', { name: 'This year' }).click();

  // It belongs to this project: it's back after a reload, and Home doesn't list it.
  await page.reload();
  await expect(page.getByRole('navigation', { name: 'Dashboards' }).getByText('Delivery health')).toBeVisible();
  await expect(period.getByRole('radio', { name: 'This year' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('navigation', { name: 'Dashboards' }).getByText('Delivery health').click();
  await expect(period.getByRole('radio', { name: 'Last 30 days' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('navigation', { name: 'Dashboards' }).getByRole('button', { name: 'Overview' }).click();
  const projectUrl = page.url();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' }).click();
  await expect(page.getByRole('navigation', { name: 'Dashboards' }).getByRole('button', { name: 'My work' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Dashboards' }).getByText('Delivery health')).toHaveCount(0);
  await page.goto(projectUrl);
  await expect(page.getByRole('navigation', { name: 'Dashboards' })).toBeVisible();
});

test('plans, starts and completes a sprint', async () => {
  // Sprints lives in the "More views" menu next to the core views.
  await page.getByRole('navigation', { name: 'Project views' }).getByRole('button', { name: 'More views and tools' }).click();
  await page.getByRole('menuitem', { name: /^Sprints/ }).click();
  await expect(page).toHaveURL(/\/sprints/);
  await page.getByRole('button', { name: 'New sprint' }).click();
  await page.getByRole('dialog').getByLabel('Goal').fill('Ship the launch notes');
  await page.getByRole('button', { name: 'Create sprint' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  const lane = page.getByRole('region', { name: 'Sprint 1', exact: true });
  await expect(lane).toBeVisible();

  // Plan the task from the backlog, then start the sprint from its lane.
  const backlog = page.getByRole('region', { name: 'Backlog' });
  await backlog.getByRole('checkbox', { name: 'Select Write release notes' }).click();
  await backlog.getByRole('button', { name: 'Move 1 to…' }).click();
  await page.getByRole('menuitem', { name: /Sprint 1/ }).click();
  await expect(lane.getByRole('button', { name: 'Write release notes', exact: true })).toBeVisible();

  // Estimate it in story points from the task panel; the lane adds them up.
  await lane.getByRole('button', { name: 'Write release notes', exact: true }).click();
  const points = page.getByLabel('Story points');
  await points.fill('5');
  await points.press('Tab');
  await expect(points).toHaveValue('5');
  await page.keyboard.press('Escape');
  await expect(page).not.toHaveURL(/task=/);
  await expect(lane).toContainText('5 pts');

  await lane.getByRole('button', { name: 'Start' }).click();
  const activePanel = page.getByRole('region', { name: 'Active sprint: Sprint 1' });
  await expect(activePanel).toBeVisible();
  await expect(activePanel.getByText('0 / 5')).toBeVisible();

  // The report is live while the sprint runs.
  await activePanel.getByRole('button', { name: 'Report' }).click();
  const liveReport = page.getByRole('dialog', { name: 'Sprint 1 report' });
  await expect(liveReport.getByText('Live: updates as the sprint goes', { exact: false })).toBeVisible();
  await expect(liveReport.getByRole('meter', { name: 'Commitment delivered' })).toHaveAttribute('aria-valuenow', '0');
  await expect(liveReport.getByRole('table', { name: 'Tasks in the sprint' })).toContainText('Write release notes');
  await liveReport.getByRole('button', { name: 'Close' }).click();

  await lane.getByRole('link', { name: 'Board' }).click();
  await expect(page).toHaveURL(/\/sprints\/[0-9a-f-]+/);
  await expect(page.locator('article', { hasText: 'Write release notes' })).toBeVisible();
  await page.getByRole('link', { name: 'All sprints' }).click();
  // Completing is three steps: summary, where unfinished work goes (backlog by default here), review.
  await activePanel.getByRole('button', { name: 'Complete sprint…' }).click();
  const complete = page.getByRole('dialog');
  await complete.getByRole('button', { name: 'Next' }).click();
  await expect(complete.getByRole('combobox', { name: 'Destination for Write release notes' })).toHaveValue('backlog');
  await complete.getByRole('button', { name: 'Next' }).click();
  await expect(complete.getByText('Backlog')).toBeVisible();
  await complete.getByRole('button', { name: 'Complete sprint' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByText('Completed sprints')).toBeVisible();
  // The unfinished task went back to the backlog.
  await expect(page.getByRole('region', { name: 'Backlog' }).getByRole('button', { name: 'Write release notes', exact: true })).toBeVisible();

  // The completed sprint's report: committed 5 points, none done, and where the work went.
  await page.getByText('Completed sprints').click();
  await page.getByRole('button', { name: 'Sprint 1 report' }).click();
  const report = page.getByRole('dialog', { name: 'Sprint 1 report' });
  await expect(report.getByText('Completed', { exact: false }).first()).toBeVisible();
  const row = report.getByRole('row').filter({ hasText: 'Write release notes' });
  await expect(row).toContainText('Not done');
  await expect(row).toContainText('Moved to Backlog');
  await shot('c3-sprint-report', report);
  await report.getByRole('button', { name: 'Close' }).click();
});

test('writes a doc with autosave and a preview that drops unsafe markup', async () => {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Docs' }).click();
  await page.getByRole('button', { name: 'New page' }).first().click();
  await expect(page).toHaveURL(/\/docs\/[0-9a-f-]+/);
  await page.getByLabel('Document title').fill('Team handbook');
  // The editor opens in Visual mode; the raw markdown is in Markdown mode.
  await page.getByRole('group', { name: 'Editor mode' }).getByRole('button', { name: 'Markdown' }).click();
  await page.getByLabel('Page content (markdown)').fill(
    '# Welcome\n\nRead the **basics** first.\n\n- One\n- Two\n\n[click me](javascript:alert(1)) <img src=x onerror=alert(1)>',
  );
  await expect(page.getByText(/^(Saved|Live · saved)$/)).toBeVisible({ timeout: 10_000 });

  await page.getByRole('group', { name: 'Editor mode' }).getByRole('button', { name: 'Preview' }).click();
  const preview = page.getByRole('article', { name: 'Preview' });
  await expect(preview.getByRole('heading', { name: 'Welcome' })).toBeVisible();
  await expect(preview.getByText('click me')).toBeVisible();
  expect(await preview.locator('img').count()).toBe(0);
  const unsafeUrls = await page.evaluate(
    () =>
      [...document.querySelectorAll('[href],[src]')].filter((element) =>
        /^\s*(javascript|data|vbscript):/i.test(element.getAttribute('href') ?? element.getAttribute('src') ?? ''),
      ).length,
  );
  expect(unsafeUrls).toBe(0);
});

test('edits a page together, live, in two tabs', async () => {
  const other = await page.context().newPage();
  await other.goto(page.url());
  await expect(other.getByText('Live · saved')).toBeVisible();
  // Each tab sees the other there.
  await expect(page.getByRole('list', { name: 'Also on this page' }).getByText('Dana Reyes')).toBeAttached();
  await other.getByRole('group', { name: 'Editor mode' }).getByRole('button', { name: 'Markdown' }).click();
  const source = other.getByLabel('Page content (markdown)');
  await source.click();
  await source.press('ControlOrMeta+End');
  await source.pressSequentially('\n\nWritten in the other tab.');
  // The first tab shows it without a reload, in its Preview.
  await expect(page.getByRole('article', { name: 'Preview' }).getByText('Written in the other tab.')).toBeVisible();
  await expect(other.getByText('Live · saved')).toBeVisible({ timeout: 10_000 });

  // The other tab's cursor shows exactly where it is, with a name, in this tab's markdown.
  await page.getByRole('group', { name: 'Editor mode' }).getByRole('button', { name: 'Markdown' }).click();
  await source.press('ControlOrMeta+Home');
  const caret = page.getByTestId('remote-carets-markdown').locator('[data-name="Dana Reyes"]');
  await expect(caret).toBeVisible();
  const field = (await page.getByLabel('Page content (markdown)').boundingBox())!;
  const caretTop = async () => (await caret.boundingBox())?.y ?? -1;
  await expect.poll(caretTop).toBeLessThan(field.y + 60);
  await source.press('ControlOrMeta+End');
  await expect.poll(caretTop).toBeGreaterThan(field.y + 200);

  // The title is shared too: typed in one tab, it changes in the other (and its cursor shows there).
  const otherTitle = other.getByLabel('Document title');
  await otherTitle.click();
  await otherTitle.press('End');
  await otherTitle.pressSequentially(' v2');
  await expect(page.getByLabel('Document title')).toHaveValue('Team handbook v2');
  await expect(page.getByTestId('remote-carets-title').locator('[data-name="Dana Reyes"]')).toBeVisible();
  await expect(other.getByText('Live · saved')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('treeitem', { name: /Team handbook v2/ })).toBeVisible({ timeout: 10_000 });
  await otherTitle.press('Backspace');
  await otherTitle.press('Backspace');
  await otherTitle.press('Backspace');
  await expect(page.getByLabel('Document title')).toHaveValue('Team handbook');
  await expect(other.getByText('Live · saved')).toBeVisible({ timeout: 10_000 });
  await page.getByRole('group', { name: 'Editor mode' }).getByRole('button', { name: 'Preview' }).click();

  await other.close();
  await expect(page.getByRole('list', { name: 'Also on this page' })).toHaveCount(0);
  await page.reload();
  await page.getByRole('group', { name: 'Editor mode' }).getByRole('button', { name: 'Preview' }).click();
  await expect(page.getByRole('article', { name: 'Preview' }).getByText('Written in the other tab.')).toBeVisible();
});

test('starts a page from a template, and saves a page as one', async () => {
  const pad = (value: number) => String(value).padStart(2, '0');
  const now = new Date();
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  // Back to this page at the end, so the rest of the journey carries on where it was.
  const handbook = page.url();
  const handbookTitle = await page.getByLabel('Document title').inputValue();
  await page.getByRole('button', { name: 'New page from a template' }).click();
  const gallery = page.getByRole('dialog', { name: 'New page from a template' });
  await gallery.getByRole('button', { name: /^Retrospective/ }).click();
  await expect(gallery.getByLabel('Preview of Retrospective')).toContainText('What went well');
  await gallery.getByRole('button', { name: 'Use “Retrospective”' }).click();
  await expect(gallery).toBeHidden();
  await expect(page.getByLabel('Document title')).toHaveValue('Retrospective');
  await page.getByRole('group', { name: 'Editor mode' }).getByRole('button', { name: 'Markdown' }).click();
  await expect(page.getByLabel('Page content (markdown)')).toHaveValue(new RegExp(`^# Retrospective, ${today}`));

  // Keep it as the team's own template.
  await page.getByRole('button', { name: 'Export' }).click();
  await page.getByRole('menuitem', { name: 'Save as template…' }).click();
  const save = page.getByRole('dialog', { name: 'Save as template' });
  await save.getByLabel('Name').fill('Team retro');
  await save.getByLabel('Description').fill('Our retro, with this sprint’s date');
  await save.getByRole('button', { name: 'Save template' }).click();
  await expect(save).toBeHidden();

  await page.getByRole('button', { name: 'New page from a template' }).click();
  await gallery.getByRole('button', { name: /^Team retro/ }).click();
  await expect(gallery.getByLabel('Preview of Team retro')).toContainText(`Retrospective, ${today}`);
  await shot('b5-doc-templates', gallery);
  await gallery.getByRole('button', { name: 'Delete template' }).click();
  await expect(gallery.getByRole('button', { name: /^Team retro/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(gallery).toBeHidden();
  await page.goto(handbook);
  await expect(page.getByLabel('Document title')).toHaveValue(handbookTitle);
});

test('starts a slide page from an md2slides community template, adds md2slides blocks and opens it in md2slides', async () => {
  const handbook = page.url();
  const handbookTitle = await page.getByLabel('Document title').inputValue();
  await page.getByRole('button', { name: 'New page from a template' }).click();
  const gallery = page.getByRole('dialog', { name: 'New page from a template' });
  await gallery.getByRole('tab', { name: 'md2slides community' }).click();
  // Templates from the md2slides project, each credited, and the contributors ranked by what they made.
  const credits = gallery.getByRole('region', { name: 'md2slides contributors' });
  await expect(credits).toContainText(/\d+ templates by \d+ contributors?/);
  await expect(credits.getByRole('link').first()).toHaveAttribute('href', /^https:\/\/github\.com\//);
  const first = gallery.getByRole('list', { name: 'md2slides templates' }).getByRole('button').first();
  const name = (await first.locator('span').first().textContent())!.trim();
  await first.click();
  await expect(gallery.getByText(/^Made by/)).toBeVisible();
  await shot('b5-md2slides-community', gallery);
  await gallery.getByRole('button', { name: 'Use template' }).click();
  await expect(gallery).toBeHidden();
  await expect(page.getByLabel('Document title')).toHaveValue(name);

  // Every md2slides block, from md2slides' own list.
  // The toolbar's Add block (the visual editor has one per block too).
  await page.getByRole('button', { name: 'Add block' }).first().click();
  await page.getByRole('menuitem', { name: 'All md2slides blocks…' }).click();
  const blocks = page.getByRole('dialog', { name: 'md2slides blocks' });
  await blocks.getByLabel('Search md2slides blocks').fill('chart');
  await expect(blocks.getByRole('button', { name: /Donut chart/ })).toBeVisible();
  await shot('c5-md2slides-blocks', blocks);
  await blocks.getByRole('button', { name: /Donut chart/ }).click();
  await expect(blocks).toBeHidden();
  await page.getByRole('group', { name: 'Editor mode' }).getByRole('button', { name: 'Markdown' }).click();
  await expect(page.getByLabel('Page content (markdown)')).toHaveValue(/:::chart/);

  // Opens in md2slides' own player, with the deck in the link's # fragment (the site is stubbed here).
  await context.route('https://md2slides.cybertechmind.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>md2slides</title>' }));
  const opened = context.waitForEvent('page');
  await page.getByRole('button', { name: 'Export' }).click();
  await page.getByRole('menuitem', { name: /Open in md2slides/ }).click();
  const viewer = await opened;
  await viewer.waitForURL(/^https:\/\/md2slides\.cybertechmind\.com\/v#[A-Za-z0-9_-]{20,}$/);
  await viewer.close();
  await context.unroute('https://md2slides.cybertechmind.com/**');
  await page.goto(handbook);
  await expect(page.getByLabel('Document title')).toHaveValue(handbookTitle);
});

test('presents a page as md2slides slides, with speaker notes', async () => {
  await page.getByRole('group', { name: 'Editor mode' }).getByRole('button', { name: 'Markdown' }).click();
  const source = page.getByLabel('Page content (markdown)');
  await source.click();
  await source.press('ControlOrMeta+End');
  await source.pressSequentially('\n\n---\n\n## Release plan\n\nShip on Friday\n\nNote: check #1 before saying a date');
  await expect(page.getByText('Live · saved')).toBeVisible({ timeout: 10_000 });
  // md2slides' presenter, rendered by md2slides' own engine: the slide, what's next and the notes.
  await page.getByRole('button', { name: 'Present Slides' }).click();
  const notesLabel = page.getByText('Speaker notes', { exact: true });
  await expect(notesLabel).toBeVisible({ timeout: 20_000 });
  // Exact: the studio's Markdown, still open under the presenter, holds the same words.
  const note = page.getByText('check #1 before saying a date', { exact: true });
  for (let step = 0; step < 40 && !(await note.isVisible()); step++) await page.keyboard.press('ArrowRight');
  await expect(note).toBeVisible();
  await shot('c5-slide-notes');
  await page.keyboard.press('Escape');
  await expect(notesLabel).toBeHidden();
  await page.getByRole('group', { name: 'Editor mode' }).getByRole('button', { name: 'Preview' }).click();
});

test('edits a page as slides, in the Markdown or on the slides', async () => {
  await page.getByRole('group', { name: 'Editor mode' }).getByRole('button', { name: 'Slides' }).click();
  // md2slides' studio: the Markdown beside the slides, the Design panel and the slide strip.
  const source = page.getByLabel('Deck Markdown');
  await expect(source).toHaveValue(/## Release plan/, { timeout: 20_000 });
  await expect(page.getByText('Design', { exact: true }).first()).toBeVisible();
  await shot('c5-slides-studio');
  // On the slides: the Markdown goes away and a title is typed over where it stands.
  await page.getByRole('radiogroup', { name: 'Edit mode' }).getByRole('radio', { name: 'On slides' }).click();
  await expect(source).toBeHidden();
  await page.getByRole('button', { name: /^Slide \d+: Release plan$/ }).click();
  await page.locator('[data-spot]', { hasText: /^Release plan$/ }).click();
  const typing = page.getByRole('textbox', { name: 'Text on the slide' });
  await typing.fill('Release plan for Friday');
  await typing.press('Enter');
  await page.getByRole('radiogroup', { name: 'Edit mode' }).getByRole('radio', { name: 'Markdown' }).click();
  await expect(source).toHaveValue(/## Release plan for Friday/);
  await expect(page.getByText('Live · saved')).toBeVisible({ timeout: 10_000 });
  await page.getByRole('group', { name: 'Editor mode' }).getByRole('button', { name: 'Preview' }).click();
});

test('makes an architecture diagram in the docs, and puts one inside a page', async () => {
  const handbook = page.url();
  await page.getByRole('button', { name: 'New architecture diagram' }).first().click();
  await expect(page.getByLabel('Document title')).toHaveValue('Untitled diagram');
  await page.getByLabel('Document title').fill('How it fits together');
  // Text on the left, the diagram on the right as you type.
  const source = page.getByLabel('Diagram as text');
  await expect(source).toHaveValue(/Web app => API/, { timeout: 20_000 });
  await source.click();
  await source.press('ControlOrMeta+End');
  await source.pressSequentially('\nAPI -> Billing service');
  const studio = page.locator('[data-md2slides-diagram]');
  await expect(studio.getByRole('figure').or(studio.locator('[role=img]')).first()).toContainText('Billing service');
  await expect(page.getByText('Live · saved')).toBeVisible({ timeout: 10_000 });
  await shot('c5-architecture-diagram');
  await page.reload();
  await expect(source).toHaveValue(/API -> Billing service$/, { timeout: 20_000 });

  // As a block inside a normal page.
  await page.goto(handbook);
  await page.getByRole('group', { name: 'Editor mode' }).getByRole('button', { name: 'Visual' }).click();
  await page.getByRole('button', { name: 'Add component / slide block' }).click();
  await page.getByRole('menuitem', { name: 'Architecture diagram' }).click();
  await expect(page.getByText('GitHub Actions').first()).toBeVisible();
  await page.getByRole('button', { name: 'Edit diagram' }).click();
  await source.fill('Shopper -> Checkout');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText('Checkout', { exact: true })).toBeVisible();
  await page.getByRole('group', { name: 'Editor mode' }).getByRole('button', { name: 'Preview' }).click();
  await expect(page.getByRole('article', { name: 'Preview' }).getByText('Checkout', { exact: true })).toBeVisible();
});

/** Stands in for Md2Magic's apps, which are other sites: it asks for its text, shows it, and closes with Escape. */
const DRAWING_APP = `<!doctype html><title>App</title><pre id=text></pre><script>
  const say = (message) => parent.postMessage(message, '*');
  addEventListener('message', ({ data }) => {
    if (data?.type !== 'md2magic:show') return;
    document.getElementById('text').textContent = data.mode + ' ' + data.md;
    say({ type: 'md2magic:size', height: 300 });
    say({ type: 'md2magic:shown' });
  });
  addEventListener('keydown', ({ key }) => key === 'Escape' && say({ type: 'md2magic:close' }));
  say({ type: 'md2magic:ready' });
</script>`;

test('draws a database inside a page with Md2Magic, and opens it large', async () => {
  await context.route(/^https:\/\/md2(db|api|slides|arch)\.cybertechmind\.com\/embed$/, (route) => route.fulfill({ contentType: 'text/html', body: DRAWING_APP }));
  const modes = page.getByRole('group', { name: 'Editor mode' });
  await modes.getByRole('button', { name: 'Visual' }).click();
  await page.getByRole('button', { name: 'Add component / slide block' }).click();
  await page.getByRole('menuitem', { name: 'Database' }).click();
  const drawn = page.frameLocator('iframe[title="Database"]');
  await expect(drawn.locator('#text')).toContainText('view // Say why each table is there');
  // Its text is a click away, and the drawing follows it.
  await page.getByRole('button', { name: 'Edit text' }).click();
  await page.getByLabel('Database as text').fill('Table invoice {\n  id int [pk]\n}');
  await expect(drawn.locator('#text')).toHaveText('view Table invoice {\n  id int [pk]\n}');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText('Live · saved')).toBeVisible({ timeout: 10_000 });

  await modes.getByRole('button', { name: 'Preview' }).click();
  await expect(drawn.locator('#text')).toContainText('Table invoice');
  await page.getByTitle('Database', { exact: true }).hover();
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  const large = page.getByRole('dialog', { name: 'Database' });
  await expect(large.frameLocator('iframe').locator('#text')).toContainText('present Table invoice');
  // The keys belong to the app: here, Escape is its own way out.
  await expect(async () => {
    await page.keyboard.press('Escape');
    await expect(large).toBeHidden({ timeout: 500 });
  }).toPass();
});

/** Stands in for Md2Magic itself: it lists the cards that it gets, and says which one is chosen. */
const MD2MAGIC = `<!doctype html><title>Md2Magic</title><pre></pre><ul></ul><script>
  addEventListener('message', ({ data, origin }) => {
    if (data?.type !== 'md2magic:file') return;
    document.querySelector('pre').textContent = data.text;
    document.querySelector('ul').replaceChildren(...Object.entries(data.cards).map(([key, card]) => {
      const button = document.createElement('button');
      button.textContent = key + ': ' + card.title + (card.status ? ', ' + card.status.name : '');
      button.onclick = () => parent.postMessage({ type: 'md2magic:card', id: card.id }, origin);
      return button;
    }));
  });
  parent.postMessage({ type: 'md2magic:ready' }, '*');
</script>`;

test('shows the tasks of a page in Md2Magic with their title and status, and opens one', async () => {
  await context.route('https://md2magic.cybertechmind.com/view', (route) => route.fulfill({ contentType: 'text/html', body: MD2MAGIC }));
  const modes = page.getByRole('group', { name: 'Editor mode' });
  await modes.getByRole('button', { name: 'Markdown' }).click();
  const source = page.getByLabel('Page content (markdown)');
  await source.click();
  await source.press('ControlOrMeta+End');
  await source.pressSequentially('\n\n:::task 1\n:::\n\n:::task 99999\n:::\n');
  await expect(page.getByText('Live · saved')).toBeVisible({ timeout: 10_000 });
  await modes.getByRole('button', { name: 'Md2Magic' }).click();
  const inside = page.frameLocator('iframe[title$="in Md2Magic"]');
  await expect(inside.locator('pre')).toContainText('[Task #1](#card-task-1)');
  await expect(inside.getByRole('button', { name: 'task-99999: This task is not available to you.' })).toBeVisible();
  const card = inside.getByRole('button', { name: /^task-1: .+, .+/ });
  const title = /^task-1: (.+), /.exec((await card.textContent())!)![1]!;
  await card.click();
  await expect(page).toHaveURL(/[?&]task=[0-9a-f-]{36}/);
  await expect(page.getByRole('dialog').getByText(title).or(page.getByRole('dialog').locator(`[value="${title}"]`)).first()).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('dialog')).toBeHidden();
  await modes.getByRole('button', { name: 'Preview' }).click();
});

test('adds a sub-page that survives a reload', async () => {
  const parentUrl = page.url();
  await page.getByRole('treeitem', { name: /Team handbook/ }).hover();
  await page.getByRole('button', { name: 'Add inside Team handbook' }).click();
  await page.getByRole('menuitem', { name: 'New page' }).click();
  await expect(page).not.toHaveURL(parentUrl);
  await expect(page.getByLabel('Document title')).toHaveValue('Untitled');
  await page.getByLabel('Document title').fill('First week');
  await expect(page.getByText(/^(Saved|Live · saved)$/)).toBeVisible({ timeout: 10_000 });
  await page.reload();
  await expect(page.getByRole('treeitem', { name: /First week/ })).toBeVisible();
});

test('makes a folder and drags a page into it', async () => {
  await page.getByRole('button', { name: 'New folder' }).first().click();
  await expect(page.getByLabel('Folder name')).toHaveValue('New folder');
  await page.getByLabel('Folder name').fill('Handbooks');
  await page.getByLabel('Folder name').press('Enter');
  const folder = page.getByRole('treeitem', { name: /Handbooks/ });
  await expect(folder).toBeVisible();
  await expect(page.getByText('This folder is empty.', { exact: false })).toBeVisible();

  const handbookRow = page.getByRole('treeitem', { name: /Team handbook/ }).locator('> div');
  await handbookRow.dragTo(folder.locator('> div'));
  await expect(folder.getByRole('treeitem', { name: /Team handbook/ })).toBeVisible();
  await expect(page.getByRole('article').getByRole('link', { name: /Team handbook/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('treeitem', { name: /Handbooks/ }).getByRole('treeitem', { name: /Team handbook/ })).toBeVisible();
});

test('creates a task in a project that has no lists yet', async () => {
  await page.getByRole('button', { name: 'New space' }).click();
  await page.getByRole('menuitem', { name: 'Blank space' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('Ops');
  await page.getByRole('button', { name: 'Create space' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.getByRole('button', { name: /^Task$|New task/ }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New task' });
  await dialog.getByRole('button', { name: /^Project:/ }).click();
  await page.getByRole('option', { name: 'Ops' }).click();
  await dialog.getByLabel('Task name').fill('Renew the TLS certificate');
  await dialog.getByRole('button', { name: /^Priority:/ }).click();
  await page.getByRole('option', { name: 'High' }).click();
  await dialog.getByRole('button', { name: 'Create Task' }).click();
  await expect(dialog).toBeHidden();
  const task = page.getByRole('dialog', { name: 'Renew the TLS certificate' });
  await expect(task.getByLabel('Task title')).toHaveValue('Renew the TLS certificate');
  await page.keyboard.press('Escape');
  await page.getByRole('complementary', { name: 'Workspace navigation' }).getByText('Ops', { exact: true }).click();
  await expect(page.getByRole('button', { name: 'Renew the TLS certificate' })).toBeVisible();
});

test('sets up leave types, a department and a profile', async () => {
  await page.getByRole('link', { name: 'Leave types' }).click();
  await page.getByRole('button', { name: 'New leave type' }).click();
  await page.getByLabel('Name').fill('Annual leave');
  await page.getByLabel('Days per year').fill('20');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.getByRole('button', { name: 'New leave type' }).click();
  await page.getByLabel('Name').fill('Wellbeing day');
  await page.getByLabel('Days per year').fill('2');
  await page.getByLabel('Needs approval').click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Auto-approved')).toBeVisible();
  // A5: the organization's holidays (a past day, so the journey's time off later keeps its count).
  await page.getByLabel('Holiday date').fill(`${new Date().getFullYear()}-01-01`);
  await page.getByLabel('Holiday', { exact: true }).fill('New Year');
  await page.getByRole('button', { name: 'Add holiday' }).click();
  await expect(page.getByRole('list', { name: /Holidays in/ }).getByText('New Year')).toBeVisible();

  await page.getByRole('link', { name: 'Departments' }).click();
  await page.getByRole('button', { name: 'New department' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('Product');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('heading', { name: 'Product' })).toBeVisible();

  await page.getByRole('link', { name: 'Directory' }).click();
  await page.getByRole('button', { name: "Edit Dana Reyes's profile" }).click();
  await page.getByLabel('Job title').fill('Head of Product');
  await page.getByLabel('Department').click();
  await page.getByRole('option', { name: 'Product' }).click();
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByRole('cell', { name: /Head of Product/ })).toBeVisible();
});

test("requests time off, can't approve it themselves, and auto-approved leave updates the balance", async () => {
  await page.getByRole('link', { name: 'Time off' }).click();
  await page.getByRole('button', { name: 'Request time off' }).click();
  await page.getByLabel('First day').fill('2026-12-07');
  await page.getByLabel('Last day').fill('2026-12-11');
  await expect(page.getByText('5 working days')).toBeVisible();
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByText('Pending', { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Approvals' }).click();
  await expect(page.getByText('someone else needs to decide')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0);

  await page.getByRole('link', { name: 'Time off' }).click();
  await page.getByRole('button', { name: 'Request time off' }).click();
  await page.getByLabel('Type').click();
  await page.getByRole('option', { name: 'Wellbeing day' }).click();
  await page.getByLabel('First day').fill('2026-12-14');
  await page.getByLabel('Last day').fill('2026-12-14');
  await expect(page.getByText('approved automatically')).toBeVisible();
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByText('Approved', { exact: true })).toBeVisible();
  await expect(page.getByText('of 2 days left')).toBeVisible();

  // The approved day shows on the team calendar, dates and names only; the pending week doesn't.
  const months = (2026 - new Date().getFullYear()) * 12 + 11 - new Date().getMonth();
  for (let step = 0; step < Math.abs(months); step++) await page.getByRole('button', { name: months > 0 ? 'Next month' : 'Previous month' }).click();
  const calendar = page.getByRole('table', { name: /Who’s away, December 2026/ });
  await expect(calendar.getByRole('cell', { name: /December 14: .+ away$/ })).toBeVisible();
  await expect(calendar.getByRole('cell', { name: /December 8: nobody away$/ })).toBeVisible();
});

test('clocks in, takes a break, clocks out, and shows on the team week', async () => {
  await page.getByRole('link', { name: 'Attendance' }).click();
  await expect(page.getByRole('heading', { name: 'You’re not clocked in' })).toBeVisible();
  await page.getByRole('button', { name: 'Clock in' }).click();
  await expect(page.getByRole('heading', { name: /^Working since / })).toBeVisible();
  await page.getByRole('button', { name: 'Start break' }).click();
  await expect(page.getByRole('heading', { name: /^On a break since / })).toBeVisible();
  await page.getByRole('button', { name: 'End break' }).click();
  await expect(page.getByRole('heading', { name: /^Working since / })).toBeVisible();
  const team = page.getByRole('table', { name: /^Team attendance/ });
  await expect(team.getByText('In now')).toBeVisible();
  await page.getByRole('button', { name: 'Clock out' }).click();
  await expect(page.getByRole('heading', { name: 'You’re not clocked in' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Your recent shifts' }).getByRole('listitem')).toHaveCount(1);
  await expect(page.getByRole('list', { name: 'Your recent shifts' })).toContainText('1 break');
  await expect(team.getByText('In now')).toHaveCount(0);
});

test('corrects a shift as HR, with a reason, and exports the week as CSV', async () => {
  await page.getByText(/^Shifts this week/).click();
  await page.getByRole('button', { name: /^Correct .+’s shift on / }).click();
  const dialog = page.getByRole('dialog', { name: /^Correct .+’s shift$/ });
  // Two hours before the clock-out, in the browser's own time zone.
  const end = await dialog.getByLabel('Clocked out').inputValue();
  const start = new Date(new Date(end).getTime() - 2 * 3_600_000);
  const pad = (value: number) => String(value).padStart(2, '0');
  await dialog.getByLabel('Clocked in').fill(`${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}T${pad(start.getHours())}:${pad(start.getMinutes())}`);
  await expect(dialog.getByRole('button', { name: 'Save correction' })).toBeDisabled();
  await dialog.getByLabel('Reason').fill('Clocked in late from the train');
  await shot('e4-attendance-correct', dialog);
  await dialog.getByRole('button', { name: 'Save correction' }).click();
  await expect(dialog).toBeHidden();
  const shifts = page.getByRole('list', { name: 'Shifts this week' });
  await expect(shifts.getByText('Corrected')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Your recent shifts' }).getByText('Corrected')).toBeVisible();
  await expect(shifts).toContainText(/2h|1h 59m/);
  await shot('e4-attendance-team', page.locator('section[aria-labelledby="team-week"]'));

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^attendance-.+\.csv$/);
  const csv = (await import('node:fs')).readFileSync((await file.path())!, 'utf8');
  expect(csv).toContain('"Person","Date","Clock in","Clock out"');
  expect(csv).toContain('"Clocked in late from the train"');
});

test('creates a custom role and lists members', async () => {
  await page.getByRole('link', { name: 'Roles' }).click();
  await page.getByRole('button', { name: 'New role' }).click();
  await page.getByLabel('Role name').fill('Contractor');
  await page.getByRole('button', { name: 'Save role' }).click();
  await expect(page.getByText('Contractor')).toBeVisible();

  await page.getByRole('link', { name: 'Members' }).click();
  await expect(page.getByRole('main').getByRole('heading', { name: 'Members' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('listitem').filter({ hasText: 'Dana Reyes' })).toBeVisible();
});

test('checks access and says which policy decides', async () => {
  await page.getByRole('link', { name: 'Access', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Access' })).toBeVisible();
  const result = page.getByRole('region', { name: 'Result' });
  await expect(result.getByText('Allowed', { exact: true })).toBeVisible();
  await expect(result.getByRole('list', { name: 'Why' }).getByRole('listitem').first()).toContainText(/allow.*Full access/i);
  // Owners can delete the workspace; the answer names the role and the permission.
  await page.getByLabel('Permission').selectOption('workspace.manage');
  await expect(result).toContainText('role Owner');
  await expect(result.getByText('Allowed', { exact: true })).toBeVisible();
  // "Why?" on a refusal opens this checker on the permission the server named.
  await page.goto(page.url().replace(/\/access.*$/, '/access?permission=task.delete'));
  await expect(page.getByLabel('Permission')).toHaveValue('task.delete');
  await expect(result.getByText('Allowed', { exact: true })).toBeVisible();
  await shot('e3-access-why', page.locator('main'));
});

test('shows the workspace audit log without IP addresses', async () => {
  await page.getByRole('link', { name: 'Audit log' }).click();
  await expect(page.getByRole('cell', { name: 'workspace.create' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'IP' })).toHaveCount(0);
});

test('connects GitHub with a status mapping, a sync log and a pull request inbox', async () => {
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Connect a repository' }).click();
  const connect = page.getByRole('dialog', { name: 'Connect a GitHub repository' });
  await connect.getByLabel('Repository').fill('acme/web');
  await connect.getByLabel('When: Closed without merging').click();
  await page.getByRole('option', { name: 'Move to “Active”' }).click();
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  const secret = page.getByRole('dialog', { name: 'Add the webhook to acme/web' });
  await expect(secret).toBeVisible();
  // Kept for the next step, which plays GitHub sending a pull request.
  github.url = await secret.getByRole('textbox').nth(0).inputValue();
  github.secret = await secret.getByRole('textbox').nth(1).inputValue();
  await page.keyboard.press('Escape');

  const mapping = page.getByRole('table', { name: 'Status mapping' });
  await expect(mapping.getByRole('row').filter({ hasText: 'Closed without merging' })).toContainText('Active');
  await page.getByRole('button', { name: 'Sync log' }).click();
  await expect(page.getByRole('dialog', { name: 'acme/web: sync log' }).getByText('Nothing received yet.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('region', { name: 'Pull requests without a task' })).toContainText('Every pull request mentions a task');
});

test('shows a linked pull request in the task table', async () => {
  // A task of its own, so the status sync on "opened" moves nothing other steps rely on.
  const workspaceId = /\/w\/([0-9a-f-]+)/.exec(page.url())![1];
  const gql = async <T,>(query: string, variables: Record<string, unknown>): Promise<T> => {
    const response = await page.request.post('/api/graphql', { data: { query, variables }, headers: { origin: new URL(page.url()).origin } });
    const body = (await response.json()) as { data: T; errors?: unknown[] };
    expect(body.errors).toBeUndefined();
    return body.data;
  };
  // In the same list as the Product tasks the table shows.
  const { searchTasks } = await gql<{ searchTasks: { items: { listId: string }[] } }>('query($w: ID!) { searchTasks(workspaceId: $w, query: { search: "Write release notes", pageSize: 1 }) { items { listId } } }', { w: workspaceId });
  const { createTask } = await gql<{ createTask: { number: number } }>('mutation($w: ID!, $l: ID!) { createTask(workspaceId: $w, listId: $l, input: { title: "Wire up the GitHub app" }) { number } }', {
    w: workspaceId,
    l: searchTasks.items[0]!.listId,
  });
  const prefix = /Tasks are mentioned as ([A-Za-z]+)-42/.exec((await page.getByText(/Tasks are mentioned as/).first().textContent()) ?? '')![1];
  const body = JSON.stringify({
    action: 'opened',
    repository: { full_name: 'acme/web' },
    pull_request: { number: 7, title: `${prefix}-${createTask.number}: wire up the app`, body: '', html_url: 'https://github.com/acme/web/pull/7', state: 'open', merged: false, head: { ref: 'app' }, user: { login: 'dana' } },
  });
  const delivered = await fetch(github.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-github-event': 'pull_request', 'x-github-delivery': randomUUID(), 'x-hub-signature-256': `sha256=${createHmac('sha256', github.secret).update(body).digest('hex')}` },
    body,
  });
  expect(await delivered.json()).toEqual({ result: 'ok' });

  await page.getByRole('complementary', { name: 'Workspace navigation' }).getByText('Product').click();
  await page.getByRole('navigation', { name: 'Project views' }).getByRole('link', { name: 'Table', exact: true }).click();
  // The task and its link came in through the API, behind the page's back: load the table afresh.
  await page.reload();
  const row = page.getByRole('row').filter({ hasText: 'Wire up the GitHub app' });
  await expect(row).toContainText('Open');
  await expect(page.getByRole('columnheader', { name: /Pull request/ })).toBeVisible();
  await shot('c1-table-pull-requests');
});

test('turns on AI and summarises a task', async () => {
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  const card = page.getByRole('region', { name: 'AI settings' });
  await card.getByLabel('Turn on AI for this workspace').click();
  await card.getByLabel('AI model').click();
  await page.getByRole('option', { name: 'fake-large' }).click();
  await card.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('AI is on, using Fake AI')).toBeVisible();
  await shot('e5-ai-settings', card);

  await page.getByRole('complementary', { name: 'Workspace navigation' }).getByText('Product').click();
  await page.getByRole('navigation', { name: 'Project views' }).getByRole('link', { name: 'Table', exact: true }).click();
  await page.getByRole('row').filter({ hasText: 'Write release notes' }).click();
  await page.getByRole('button', { name: 'Summarise this task with AI' }).click();
  const summary = page.getByRole('dialog', { name: 'AI summary of this task' });
  // The fake model says what it was asked: the task's title came through, as plain text.
  await expect(summary.getByTestId('ai-summary')).toContainText('summarize_task');
  await expect(summary.getByTestId('ai-summary')).toContainText('Write release notes');
  await expect(summary).toContainText('Fake AI · fake-large');
  await shot('e5-ai-summary');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
});

test('files a bug report with redacted diagnostics, spots a duplicate and moves it through QA', async () => {
  await page.getByRole('complementary', { name: 'Workspace navigation' }).getByText('Product').click();
  await page.getByRole('navigation', { name: 'Project views' }).getByRole('button', { name: /More views/ }).click();
  await page.getByRole('menuitem', { name: 'Bugs' }).click();
  await expect(page.getByText('No open reports')).toBeVisible();

  // Something goes wrong on the page: an error with a secret in it, and a failed request.
  await page.evaluate(async () => {
    console.error('Checkout failed: token=abcdef1234567890');
    await fetch('/api/definitely-missing?access_token=leaky').catch(() => undefined);
  });
  // Those were on purpose: keep them out of the "no browser errors" check at the end.
  await expect.poll(() => consoleErrors.some((text) => text.includes('Checkout failed'))).toBe(true);
  for (let index = consoleErrors.length - 1; index >= 0; index -= 1) {
    if (/Checkout failed|definitely-missing|404 \(Not Found\)/.test(consoleErrors[index]!)) consoleErrors.splice(index, 1);
  }

  await page.getByRole('button', { name: 'Report a bug' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Report a bug or give feedback' });
  await dialog.getByLabel('Title').fill('Checkout button does nothing');
  await dialog.getByLabel('Severity').click();
  await page.getByRole('option', { name: 'P1 · Critical' }).click();
  await dialog.getByLabel('Expected result').fill('The order is placed');
  await dialog.getByLabel('Actual result').fill('Nothing happens and the console shows an error');
  await dialog.getByLabel(/Steps to reproduce/).fill('Add an item to the cart\nClick “Checkout”');
  await expect(dialog).toContainText(/console lines? \(\d+ errors?\)/);
  await shot('e6-report-bug', dialog);
  await dialog.getByRole('button', { name: 'File report' }).click();

  // The report opens: steps, environment and the redacted console and network.
  const detail = page.getByRole('dialog').filter({ hasText: 'Steps to reproduce' });
  await expect(detail.getByRole('heading', { name: 'Checkout button does nothing' })).toBeVisible();
  await expect(detail).toContainText('Click “Checkout”');
  const consoleLog = detail.getByRole('list', { name: 'Console' });
  await expect(consoleLog).toContainText('Checkout failed');
  await expect(consoleLog).not.toContainText('abcdef1234567890');
  await detail.getByRole('tab', { name: /Network/ }).click();
  const network = detail.getByRole('list', { name: 'Network' });
  await expect(network).toContainText('404');
  await expect(network).not.toContainText('leaky');
  // The session replay of the page plays in rrweb's sandboxed frame (no scripts).
  const replay = detail.getByTestId('session-replay');
  await expect(replay.locator('iframe')).toHaveCount(1, { timeout: 15_000 });
  await expect(replay.locator('iframe')).toHaveAttribute('sandbox', 'allow-same-origin');
  // The recorded page is on screen before playing: the app as the reporter saw it.
  await expect(replay.frameLocator('iframe').locator('body')).toContainText('Product', { timeout: 15_000 });
  await replay.getByRole('button', { name: 'Play replay' }).click();
  await expect(replay.getByRole('button', { name: 'Pause replay' })).toBeVisible();
  await replay.getByRole('button', { name: 'Pause replay' }).click();
  await shot('e6-bug-detail', detail);
  await shot('e6-session-replay', replay);
  // Fix with AI: the report as a brief for an assistant (the same as the bugFixContext agent tool).
  const ai = detail.getByRole('region', { name: 'Fix with AI' });
  await ai.getByText(/^Preview/).click();
  await expect(ai.getByTestId('ai-fix-prompt')).toContainText('# Fix bug #');
  await expect(ai.getByTestId('ai-fix-prompt')).toContainText('## What to do');
  await shot('e6-fix-with-ai', ai);

  // QA: confirm, fix, ask for a retest, verify.
  await detail.getByRole('button', { name: 'Confirm' }).click();
  await detail.getByRole('button', { name: 'Mark fixed' }).click();
  await detail.getByRole('button', { name: 'Ask for a retest' }).click();
  await detail.getByRole('button', { name: 'Verify' }).click();
  await expect(detail).toContainText('Verified');
  await page.keyboard.press('Escape');

  // A second, similar report: the dialog points at the first one, and it can be linked as a duplicate.
  await page.getByRole('button', { name: 'Report a bug' }).first().click();
  await dialog.getByLabel('Title').fill('Checkout button does nothing at all');
  await expect(dialog.getByRole('status')).toContainText('Checkout button does nothing');
  await dialog.getByRole('button', { name: 'File report' }).click();
  await expect(detail.getByRole('heading', { name: 'Checkout button does nothing at all' })).toBeVisible();
  await detail.getByRole('button', { name: 'Duplicate of this' }).first().click();
  await expect(detail).toContainText('Duplicate of');
  await page.keyboard.press('Escape');

  // The list: open reports only by default; any state shows both.
  const list = page.getByRole('list', { name: 'Bug reports' });
  await page.getByLabel('QA state').click();
  await page.getByRole('option', { name: 'Any state' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(2);
  await shot('e6-bugs-list');
});

test('opens the platform admin console after promotion by the operator CLI', async () => {
  const output = execFileSync('node', ['dist/cli/promote-super-admin.js', email], { cwd: API_DIR, env: apiEnv() }).toString();
  expect(output).toContain('Granted SUPER_ADMIN');

  await page.reload();
  await page.getByRole('button', { name: /Dana Reyes/ }).click();
  await page.getByRole('menuitem', { name: 'Platform admin' }).click();
  await expect(page).toHaveURL(/\/admin\/users/);
  await page.getByLabel('Search name or email').fill(`dana+${run}`);
  const row = page.getByRole('listitem').filter({ hasText: email });
  await expect(row.getByText('You')).toBeVisible();
  await expect(row.getByRole('button', { name: /Manage/ })).toHaveCount(0);

  await page.getByRole('link', { name: 'Workspaces', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'Northwind Studio' }).first()).toBeVisible();
  await page.getByRole('link', { name: 'Audit log' }).click();
  await expect(page.getByRole('columnheader', { name: 'IP' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'admin.user.promote' }).first()).toBeVisible();
  await page.getByRole('link', { name: 'Back to workspace', exact: true }).click();
  await expect(page).toHaveURL(/\/w\//);
});

test('configures a Home block: its own title, colour and closed work, kept after a reload', async () => {
  await page.getByRole('navigation', { name: 'Apps' }).getByRole('link', { name: 'Home', exact: true }).click();
  const block = page.locator('section', { has: page.getByRole('heading', { name: 'Open work by status', exact: true }) }).last();
  await block.hover();
  await block.getByRole('button', { name: 'Block options' }).click();
  await page.getByRole('menuitem', { name: 'Configure…' }).click();
  const drawer = page.getByRole('dialog', { name: /Configure/ });
  await drawer.getByLabel('Title').fill('Team status');
  await drawer.getByRole('radio', { name: 'violet' }).click();
  await drawer.getByLabel('Include closed work').click();
  await drawer.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('heading', { name: 'Team status' })).toBeVisible();
  const renamed = page.locator('section', { has: page.getByRole('heading', { name: 'Team status', exact: true }) }).last();
  await expect(renamed.getByText('Done')).toBeVisible();
  // Saved with the layout (debounced), so it survives a reload.
  await page.waitForTimeout(1_500);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Team status' })).toBeVisible();
});

test('narrows a task list block to my urgent work and picks its columns', async () => {
  const block = page.locator('section', { has: page.getByRole('heading', { name: 'Overdue', exact: true }) }).last();
  await block.hover();
  await block.getByRole('button', { name: 'Block options' }).click();
  await page.getByRole('menuitem', { name: 'Configure…' }).click();
  const drawer = page.getByRole('dialog', { name: /Configure/ });
  await drawer.getByLabel('Only tasks assigned to me').click();
  await drawer.getByRole('group', { name: 'Priority' }).getByRole('button', { name: 'Urgent' }).click();
  // Show the number, hide the project, and put the date before the status.
  const columns = drawer.getByRole('list', { name: 'Columns' });
  await columns.getByRole('listitem').filter({ hasText: 'Number' }).getByRole('checkbox').click();
  await columns.getByRole('listitem').filter({ hasText: 'Project' }).getByRole('checkbox').click();
  await drawer.getByRole('button', { name: 'Move Date up' }).click();
  // Rows: Number, Title, then the columns in order.
  await expect(columns.getByRole('listitem').nth(2)).toContainText('Date');
  await drawer.getByRole('button', { name: 'Done' }).click();
  await expect(block.getByText('Mine · Urgent')).toBeVisible();
  await page.waitForTimeout(1_500);
  await page.reload();
  await expect(page.locator('section', { has: page.getByRole('heading', { name: 'Overdue', exact: true }) }).last().getByText('Mine · Urgent')).toBeVisible();
});

test('draws Hours per day as a line instead of bars', async () => {
  const block = page.locator('section', { has: page.getByRole('heading', { name: 'Hours per day', exact: true }) }).last();
  await block.hover();
  await block.getByRole('button', { name: 'Block options' }).click();
  await page.getByRole('menuitem', { name: 'Configure…' }).click();
  const drawer = page.getByRole('dialog', { name: /Configure/ });
  await drawer.getByRole('radiogroup', { name: 'Chart' }).getByRole('radio', { name: 'Line' }).click();
  await drawer.getByRole('button', { name: 'Done' }).click();
  await expect(block.getByText('8 h day')).toBeVisible();
});

test('draws a breakdown as a donut, with the numbers beside it', async () => {
  const block = page.locator('section', { has: page.getByRole('heading', { name: 'Team status', exact: true }) }).last();
  await block.hover();
  await block.getByRole('button', { name: 'Block options' }).click();
  await page.getByRole('menuitem', { name: 'Configure…' }).click();
  const drawer = page.getByRole('dialog', { name: /Configure/ });
  await drawer.getByRole('radiogroup', { name: 'Chart' }).getByRole('radio', { name: 'Donut' }).click();
  await drawer.getByRole('button', { name: 'Done' }).click();
  // The chart names every slice with its number and share; the legend carries the same.
  await expect(block.getByRole('img', { name: /^Tasks by status: .*\(\d+%\)/ })).toBeVisible();
  const legend = block.getByRole('list', { name: 'Tasks by status' });
  await expect(legend.getByRole('listitem').first()).toContainText('%');
  // Back to bars.
  await block.hover();
  await block.getByRole('button', { name: 'Block options' }).click();
  await page.getByRole('menuitem', { name: 'Configure…' }).click();
  await page.getByRole('dialog', { name: /Configure/ }).getByRole('radiogroup', { name: 'Chart' }).getByRole('radio', { name: 'Bars' }).click();
  await page.getByRole('dialog', { name: /Configure/ }).getByRole('button', { name: 'Done' }).click();
  await expect(block.getByRole('img', { name: /^Tasks by status/ })).toHaveCount(0);
});

test('a block follows the person picked on the page, and another narrows to chosen people', async () => {
  const blockNamed = (title: string) => page.locator('section', { has: page.getByRole('heading', { name: title, exact: true }) }).last();
  const configure = async (title: string) => {
    const block = blockNamed(title);
    await block.hover();
    await block.getByRole('button', { name: 'Block options' }).click();
    await page.getByRole('menuitem', { name: 'Configure…' }).click();
    return page.getByRole('dialog', { name: /Configure/ });
  };
  let drawer = await configure('Recently updated');
  await drawer.getByLabel("Follow the page's selection").click();
  await drawer.getByRole('button', { name: 'Done' }).click();

  drawer = await configure('Due in the next 14 days');
  await drawer.getByRole('group', { name: 'Assigned to' }).getByRole('button', { name: 'Dana Reyes' }).click();
  await drawer.getByRole('button', { name: 'Done' }).click();
  await expect(blockNamed('Due in the next 14 days').getByText('Dana Reyes', { exact: true })).toBeVisible();

  // Pick Dana in the team workload: the following block links to her, the others don't move.
  await blockNamed('Team workload').getByRole('button', { name: 'Dana Reyes' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'in blocks that follow the page' })).toContainText('Dana Reyes');
  await expect(blockNamed('Recently updated').getByText('Linked to Dana Reyes')).toBeVisible();
  await expect(blockNamed('Overdue').getByText(/Linked to/)).toHaveCount(0);
  // The chip clears it, like the bar does.
  await blockNamed('Recently updated').getByRole('button', { name: 'Clear the page selection' }).click();
  await expect(blockNamed('Recently updated').getByText(/Linked to/)).toHaveCount(0);
  await expect(page.getByText('in blocks that follow the page')).toHaveCount(0);
});

test('a named dashboard remembers its date range, and tiles show trends', async () => {
  test.setTimeout(60_000);
  await expect(page.getByRole('img', { name: /^Tasks created per week, last 8 weeks: Week of/ })).toBeVisible();
  await page.getByRole('button', { name: 'New dashboard' }).click();
  const dialog = page.getByRole('dialog', { name: 'New dashboard' });
  await dialog.getByLabel('Dashboard name').fill('Monthly review');
  await dialog.getByRole('button', { name: 'Create' }).click();
  const period = page.getByRole('radiogroup', { name: 'Period' });
  await period.getByRole('radio', { name: 'Last month' }).click();
  await expect(page.getByText(/saved with this dashboard/)).toBeVisible();
  await page.waitForTimeout(500);
  await page.reload();
  // The overview keeps its own range; the dashboard opens with the saved one.
  await expect(period.getByRole('radio', { name: 'This week' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('navigation', { name: 'Dashboards' }).getByText('Monthly review').click();
  await expect(period.getByRole('radio', { name: 'Last month' })).toHaveAttribute('aria-checked', 'true');

  // A custom range: any days, both ends included; it's saved with the dashboard too.
  await page.getByRole('button', { name: 'Custom…' }).click();
  const range = page.getByRole('dialog').filter({ hasText: 'Custom range' });
  await range.getByLabel('From', { exact: true }).fill('2026-03-10');
  await range.getByLabel('To', { exact: true }).fill('2026-03-01');
  await expect(range.getByText('The range must end on or after its first day.')).toBeVisible();
  await expect(range.getByRole('button', { name: 'Apply' })).toBeDisabled();
  await range.getByLabel('To', { exact: true }).fill('2026-03-16');
  await expect(range.getByText('7 days, both ends included.')).toBeVisible();
  await range.getByRole('button', { name: 'Apply' }).click();
  const custom = page.getByRole('button', { name: /^Mar 10 – Mar 16$/ });
  await expect(custom).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('03/10/26 – 03/16/26')).toBeVisible();
  await expect(period.getByRole('radio', { name: 'Last month' })).toHaveAttribute('aria-checked', 'false');

  // Share it with Dana's team (her department), not the whole workspace.
  await page.getByRole('button', { name: 'Monthly review options' }).click();
  await page.getByRole('menuitemradio', { name: 'Team: Product' }).click();
  await expect(page.getByRole('navigation', { name: 'Dashboards' }).getByRole('button', { name: /Monthly review/ })).toHaveAttribute('title', 'Shared with Product');
  await page.waitForTimeout(500);
  await page.reload();
  await page.getByRole('navigation', { name: 'Dashboards' }).getByText('Monthly review').click();
  await expect(page.getByRole('button', { name: /^Mar 10 – Mar 16$/ })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Monthly review options' }).click();
  await expect(page.getByRole('menuitemradio', { name: 'Team: Product' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');

  // Its owner can go back to an earlier arrangement.
  await page.getByRole('button', { name: /Arrange/ }).click();
  await page.getByRole('group', { name: /block, column/ }).first().focus();
  await page.keyboard.press('Alt+ArrowDown');
  await page.waitForTimeout(1_500);
  await page.getByRole('button', { name: 'Version history' }).click();
  const history = page.getByRole('dialog', { name: 'Version history' });
  await expect(history.getByText(/only for you/)).toBeVisible();
  await expect(history.getByRole('listitem').first()).toContainText('current');
  await history.getByRole('button', { name: 'Close' }).click();
  await expect(history).toBeHidden();
  const done = page.getByRole('button', { name: /^Done/ });
  if (await done.isVisible()) await done.click();
  await page.getByRole('navigation', { name: 'Dashboards' }).getByText('Overview').click();
});

test('goes back through layout versions and publishes the workspace default', async () => {
  await page.getByRole('button', { name: /Arrange/ }).click();
  // Move a block from the keyboard, which saves a second version.
  const first = page.getByRole('group', { name: /block, column/ }).first();
  await first.focus();
  await page.keyboard.press('Alt+ArrowDown');
  await page.waitForTimeout(1_500);
  await page.getByRole('button', { name: 'Layout' }).click();
  await page.getByRole('menuitem', { name: 'Version history…' }).click();
  const history = page.getByRole('dialog', { name: 'Version history' });
  await expect(history.getByRole('listitem').first()).toContainText('current');
  await history.getByRole('button', { name: 'Restore' }).last().click();
  await expect(page.getByText(/Restored version/)).toBeVisible();
  await page.getByRole('button', { name: 'Layout' }).click();
  await page.getByRole('menuitem', { name: 'Make this the workspace default' }).click();
  await expect(page.getByText('This is now the workspace default')).toBeVisible();
  // A team (the Product department) can have its own starting point too.
  await page.getByRole('button', { name: 'Layout' }).click();
  await page.getByRole('menuitem', { name: 'Make this the Product default' }).click();
  await expect(page.getByText('This is now the Product team’s default')).toBeVisible();
  await page.getByRole('button', { name: 'Layout' }).click();
  await page.getByRole('menuitem', { name: 'Remove the Product default' }).click();
  await expect(page.getByText('Removed the Product team’s default')).toBeVisible();
  await page.getByRole('button', { name: /^Done/ }).click();
});

test('exports the Home layout as a .tflow file and imports it back', async () => {
  await page.getByRole('button', { name: /Arrange/ }).click();
  await page.getByRole('button', { name: 'Layout' }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Export as .tflow' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('home-layout.tflow');
  const saved = await download.path();
  const file = JSON.parse(readFileSync(saved, 'utf8')) as { kind: string; payload: { pageKey: string; items: unknown[] } };
  expect(file).toMatchObject({ kind: 'dashboard-layout', payload: { pageKey: 'home' } });
  expect(file.payload.items.length).toBeGreaterThan(3);

  await page.getByLabel('Layout file to import').setInputFiles(saved);
  await expect(page.getByText('Layout imported. Undo puts the old one back.')).toBeVisible();
  // A file of another kind is refused with a reason.
  await page.getByLabel('Layout file to import').setInputFiles({ name: 'template.tflow', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ kind: 'project-template', version: 1, payload: {} })) });
  await expect(page.getByText('That file isn’t a dashboard layout')).toBeVisible();
  await page.getByRole('button', { name: /^Done/ }).click();
});

test('locks the workspace layout and previews what Reset brings back', async () => {
  await page.getByRole('button', { name: /Arrange/ }).click();
  await page.getByRole('button', { name: 'Layout' }).click();
  await page.getByRole('menuitem', { name: 'Lock it for everyone' }).click();
  await expect(page.getByText('Locked: everyone now sees the workspace default')).toBeVisible();

  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Reset this layout?' });
  await expect(confirm.getByRole('img', { name: /^What Reset brings back: / })).toBeVisible();
  await confirm.getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('button', { name: 'Layout' }).click();
  await page.getByRole('menuitem', { name: 'Unlock the workspace default' }).click();
  await expect(page.getByText('Unlocked: people can arrange the page again')).toBeVisible();
  await page.getByRole('button', { name: /^Done/ }).click();
});

test('pins a block for everyone, and unpins it', async () => {
  const block = page.locator('section', { has: page.getByRole('heading', { name: 'Priority', exact: true }) }).last();
  const options = async () => {
    await block.hover();
    await block.getByRole('button', { name: 'Block options' }).click();
  };
  await options();
  await page.getByRole('menuitem', { name: 'Pin for everyone' }).click();
  // A draft until it's published as the workspace default.
  await expect(block.getByText('Pinned for everyone once published')).toBeVisible();
  await options();
  await page.getByRole('menuitem', { name: 'Unpin for everyone' }).click();
  await expect(block.getByText('Pinned for everyone once published')).toHaveCount(0);
});

test('adds a section heading and stacks two blocks as tabs in one slot', async () => {
  await page.getByRole('button', { name: /Arrange/ }).click();
  await page.getByRole('button', { name: /Add block/ }).click();
  await page.getByRole('button', { name: 'Add Section' }).click();
  await expect(page.getByRole('heading', { name: 'Section', level: 2 })).toBeVisible();
  await page.getByRole('button', { name: /^Done/ }).click();

  // Take Team workload off the page, then stack it with Priority (from the block menus).
  const workload = page.locator('section', { has: page.getByRole('heading', { name: 'Team workload', exact: true }) }).last();
  await workload.hover();
  await workload.getByRole('button', { name: 'Block options' }).click();
  await page.getByRole('menuitem', { name: 'Remove' }).click();
  const priority = page.locator('section', { has: page.getByRole('heading', { name: 'Priority', exact: true }) }).last();
  await priority.hover();
  await priority.getByRole('button', { name: 'Block options' }).click();
  await page.getByRole('menuitem', { name: 'Stack another block here…' }).click();
  const library = page.getByRole('dialog', { name: 'Stack a block with Priority' });
  await library.getByRole('button', { name: 'Add Team workload' }).click();

  const tabs = page.getByRole('tablist', { name: 'Stacked blocks' });
  await expect(tabs.getByRole('tab')).toHaveCount(2);
  await tabs.getByRole('tab', { name: 'Team workload' }).click();
  await expect(page.getByRole('heading', { name: 'Team workload', exact: true })).toBeVisible();
  await expect(tabs.getByRole('tab', { name: 'Team workload' })).toHaveAttribute('aria-selected', 'true');

  // Move the section to the top (from the keyboard), then fold everything under it.
  await page.getByRole('button', { name: /Arrange/ }).click();
  const sectionBlock = page.getByRole('group', { name: /^Section block/ });
  await sectionBlock.focus();
  for (let row = 0; row < 60; row++) await sectionBlock.press('Alt+ArrowUp');
  await expect(sectionBlock).toHaveAttribute('aria-label', /row 1,/);
  await page.getByRole('button', { name: /^Done/ }).click();
  await page.getByRole('button', { name: 'Collapse Section' }).click();
  await expect(page.getByRole('button', { name: 'Show Section' })).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByText(/\d+ blocks hidden/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Created vs closed', exact: true })).toHaveCount(0);
  // Remembered in this browser, and never part of the saved layout.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Show Section' })).toBeVisible();
  await page.getByRole('button', { name: 'Show Section' }).click();
  await expect(page.getByRole('heading', { name: 'Created vs closed', exact: true })).toBeVisible();
});

test('drags widgets in from the tray while arranging, and the others make room', async () => {
  await page.getByRole('button', { name: /Arrange/ }).click();
  const tray = page.getByRole('complementary', { name: 'Widgets' });
  await expect(tray).toBeVisible();
  const sections = page.getByRole('heading', { name: 'Section', level: 2 });
  const before = await sections.count();
  // Click: into the first gap.
  await tray.getByRole('button', { name: 'Place Section' }).click();
  await expect(sections).toHaveCount(before + 1);
  // Drag: onto the empty rows under the blocks.
  // (The hint itself lets the pointer through to the grid behind it, so drag by coordinates.)
  // A simulated drag in a headless browser now and then loses its drop: try again until it lands,
  // never once it has (so it can't add a third).
  await expect(async () => {
    if ((await sections.count()) === before + 2) return;
    await page.getByText('Drag a widget here').evaluate((element) => element.scrollIntoView({ block: 'center' }));
    const target = (await page.getByText('Drag a widget here').boundingBox())!;
    await tray.getByRole('button', { name: 'Place Section' }).hover();
    await page.mouse.down();
    await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 12 });
    // The others move aside under a still pointer; a real browser keeps sending dragover, headless needs a nudge.
    await page.mouse.move(target.x + target.width / 2 + 2, target.y + target.height / 2 + 1, { steps: 2 });
    await page.mouse.up();
    await expect(sections).toHaveCount(before + 2, { timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  await expect(page.getByRole('status').filter({ hasText: 'Section added' })).toHaveCount(1);
  // Done hides the tray; undo the two new sections so the rest of the journey is unchanged.
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(sections).toHaveCount(before);
  await page.getByRole('button', { name: /^Done/ }).click();
  await expect(tray).toBeHidden();
});

test('builds an automation flow with an if / else branch and gets it back', async () => {
  await page.getByRole('navigation', { name: 'Main' }).getByText('Ops', { exact: true }).click();
  await page.goto(page.url().replace(/\/p\/([^/?]+).*/, '/p/$1/automations'));
  await page.getByRole('button', { name: 'New automation' }).click();
  const builder = page.getByRole('dialog', { name: 'New automation' });
  await builder.getByLabel('Automation name').fill('Urgent triage');

  // Put an if / else in front of the starter step, then add a comment to its Yes branch.
  await builder.getByRole('button', { name: 'Add a step here' }).first().click();
  await page.getByRole('menuitem', { name: 'If / else' }).click();
  const yes = builder.getByRole('region', { name: /^Yes branch of/ });
  await yes.getByRole('button', { name: 'Add a step here' }).first().click();
  await page.getByRole('menuitem', { name: 'Action' }).click();
  await builder.getByLabel('Action type').click();
  await page.getByRole('option', { name: 'Add a comment' }).click();
  await builder.getByLabel('Comment text').fill('Triage {{task}} today');
  await expect(yes.getByRole('treeitem').filter({ hasText: 'Triage' })).toBeVisible();
  await expect(page.getByText(/When a task is created, then if priority is Urgent/)).toBeVisible();
  await builder.getByRole('button', { name: 'Create automation' }).click();
  await expect(builder).toBeHidden();

  // It comes back as the same flow.
  await page.getByRole('button', { name: 'Edit' }).first().click();
  const editor = page.getByRole('dialog', { name: 'Edit automation' });
  await expect(editor.getByRole('region', { name: /^Yes branch of/ }).getByRole('treeitem')).toContainText('Triage');
  await editor.getByRole('button', { name: 'Cancel' }).click();
});

test('schedules an overdue automation with a wait', async () => {
  await page.getByRole('button', { name: 'New automation' }).click();
  const builder = page.getByRole('dialog', { name: 'New automation' });
  await builder.getByLabel('Automation name').fill('Overdue nudge');
  await builder.getByLabel('Trigger').click();
  await page.getByRole('option', { name: 'A task becomes overdue' }).click();
  await expect(builder.getByText(/Fires once per open task and due date/)).toBeVisible();

  // Wait 2 hours before the starter step.
  await builder.getByRole('button', { name: 'Add a step here' }).first().click();
  await page.getByRole('menuitem', { name: 'Wait' }).click();
  await builder.getByLabel('Wait unit').click();
  await page.getByRole('option', { name: 'hours' }).click();
  await builder.getByLabel('Wait amount').fill('2');
  await expect(builder.getByRole('treeitem').filter({ hasText: 'Wait 2 hours' })).toBeVisible();
  await expect(page.getByText(/When a task becomes overdue, then wait 2 hours, then notify/)).toBeVisible();
  await builder.getByRole('button', { name: 'Create automation' }).click();
  await expect(builder).toBeHidden();

  await page.getByRole('button', { name: 'Edit' }).last().click();
  const editor = page.getByRole('dialog', { name: 'Edit automation' });
  await expect(editor.getByRole('treeitem').first()).toContainText('Wait 2 hours');
  await editor.getByRole('button', { name: 'Cancel' }).click();
});

test('starts an automation from a template and test-runs it on a task without changing it', async () => {
  await page.getByRole('button', { name: 'New automation' }).click();
  const builder = page.getByRole('dialog', { name: 'New automation' });
  await builder.getByLabel('Start from a template').click();
  await page.getByRole('option', { name: /Nudge, then escalate overdue work/ }).click();
  await expect(builder.getByLabel('Automation name')).toHaveValue('Nudge, then escalate overdue work');
  await expect(builder.getByRole('treeitem').filter({ hasText: 'Wait 1 day' })).toBeVisible();

  await builder.getByLabel('Test run').click();
  await page.getByRole('option').first().click();
  await expect(builder.getByRole('status').filter({ hasText: /Test run on #\d+/ })).toContainText('nothing was changed');
  await expect(builder.getByRole('treeitem').filter({ hasText: 'Wait 1 day' })).toContainText('Waited');
  await builder.getByRole('button', { name: 'Create automation' }).click();
  await expect(builder).toBeHidden();
  await expect(page.getByText('Nudge, then escalate overdue work', { exact: true })).toBeVisible();
});

test('builds a move-to-list automation, then turns it off', async () => {
  await page.getByRole('button', { name: 'New automation' }).click();
  const builder = page.getByRole('dialog', { name: 'New automation' });
  await builder.getByLabel('Automation name').fill('File finished work');
  await builder.getByLabel('Trigger').click();
  await page.getByRole('option', { name: 'Status changes' }).click();
  // Turn the starter step into "Move to a list".
  await builder.getByRole('treeitem').filter({ hasText: /notify/i }).first().click();
  await builder.getByLabel('Action type').click();
  await page.getByRole('option', { name: 'Move to a list' }).click();
  await expect(builder.getByRole('button', { name: 'Create automation' })).toBeEnabled();
  await builder.getByLabel('List to move to').click();
  const target = (await page.getByRole('option').first().textContent())!.trim();
  await page.getByRole('option').first().click();
  await expect(page.getByText(new RegExp(`When status changes, then move it to ${target}`))).toBeVisible();
  await expect(builder.getByText(/goes to the end of the list, with its subtasks/)).toBeVisible();
  await shot('e1-automation-move-to-list', builder);
  await builder.getByRole('button', { name: 'Create automation' }).click();
  await expect(builder).toBeHidden();
  await expect(page.getByText(`When status changes, then move it to ${target}.`)).toBeVisible();
  // Off, so the rest of the journey's status changes leave tasks where they are.
  await page.getByRole('switch', { name: 'File finished work is on' }).click({ force: true });
  await expect(page.getByRole('switch', { name: 'File finished work is off' })).not.toBeChecked();
});

test('builds a repeating schedule and a sprint automation', async () => {
  await page.getByRole('button', { name: 'New automation' }).click();
  const builder = page.getByRole('dialog', { name: 'New automation' });
  await builder.getByLabel('Automation name').fill('Monday and Thursday stand-up nudge');
  await builder.getByLabel('Trigger').click();
  await page.getByRole('option', { name: 'On a schedule' }).click();
  await builder.getByLabel('How often').click();
  await page.getByRole('option', { name: 'Certain days of the week' }).click();
  await builder.getByRole('button', { name: 'Thu', exact: true }).click();
  await builder.getByLabel('Time of day').fill('09:30');
  await builder.getByLabel('Time zone').fill('Europe/Berlin');
  await expect(page.getByText(/When it's 09:30 every Monday and Thursday \(Europe\/Berlin\), for each open task, then notify/)).toBeVisible();
  await shot('e1-automation-schedule', builder);
  await builder.getByRole('button', { name: 'Create automation' }).click();
  await expect(builder).toBeHidden();
  await page.getByRole('switch', { name: 'Monday and Thursday stand-up nudge is on' }).click({ force: true });
  await expect(page.getByRole('switch', { name: 'Monday and Thursday stand-up nudge is off' })).not.toBeChecked();

  // Sprint triggers run for each task in the sprint.
  await page.getByRole('button', { name: 'New automation' }).click();
  const sprintRule = page.getByRole('dialog', { name: 'New automation' });
  await sprintRule.getByLabel('Trigger').click();
  await page.getByRole('option', { name: 'A sprint is completed' }).click();
  await expect(sprintRule.getByText(/the tasks it held when it was completed/)).toBeVisible();
  await expect(page.getByText(/When a sprint is completed, for each task in it, then/)).toBeVisible();
  await sprintRule.getByRole('button', { name: 'Cancel' }).click();
  await expect(sprintRule).toBeHidden();
});

test('builds a weekly recurring task from a template', async () => {
  await page.getByRole('button', { name: 'New automation' }).click();
  const builder = page.getByRole('dialog', { name: 'New automation' });
  await builder.getByLabel('Start from a template').click();
  await page.getByRole('option', { name: /Weekly recurring task/ }).click();
  await expect(builder.getByLabel('Automation name')).toHaveValue('Weekly recurring task');
  // It runs once (not per task), so its first step makes the task.
  await expect(builder.getByLabel('Runs for')).toContainText('Once (it creates a task)');
  await builder.getByRole('treeitem').filter({ hasText: /create/i }).first().click();
  await expect(builder.getByLabel('New task title')).toHaveValue('Weekly check-in {{date}}');
  await builder.getByLabel('List to create it in').click();
  const list = (await page.getByRole('option').first().textContent())!.trim();
  await page.getByRole('option').first().click();
  await builder.getByLabel('Assign the new task to').click();
  await page.getByRole('option', { name: 'Nobody' }).click();
  await expect(page.getByText(new RegExp(`When it's 09:00 every Monday \\([^)]+\\), then create “Weekly check-in \\{\\{date\\}\\}” in ${list}`))).toBeVisible();
  await expect(builder.getByText(/The steps after this one act on the new task/)).toBeVisible();
  await shot('e1-automation-create-task', builder);
  await builder.getByRole('button', { name: 'Create automation' }).click();
  await expect(builder).toBeHidden();
  // The newest card is at the bottom, where the "created" toast can cover its switch: click the switch itself.
  await page.getByRole('switch', { name: 'Weekly recurring task is on' }).dispatchEvent('click');
  await expect(page.getByRole('switch', { name: 'Weekly recurring task is off' })).not.toBeChecked();
});

test('opens an empty inbox', async () => {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Inbox' }).click();
  await expect(page).toHaveURL(/\/inbox$/);
  await expect(page.getByText('You’re all caught up')).toBeVisible();
});

test('docks the inbox as a side panel from the rail', async () => {
  const bell = page.getByRole('navigation', { name: 'Apps' }).getByRole('button', { name: /^Inbox/ });
  await bell.click();
  const panel = page.getByRole('complementary', { name: 'Inbox' });
  await expect(panel).toBeVisible();
  await expect(bell).toHaveAttribute('aria-pressed', 'true');
  await panel.getByRole('radio', { name: 'All' }).click();
  await panel.getByRole('button', { name: 'Close inbox' }).click();
  await expect(panel).toBeHidden();
});

test('filters the inbox and snoozes an item until later', async () => {
  seedInbox();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Inbox' }).click();
  // Written straight to the database, so no live event announced them: load the page afresh.
  await page.reload();
  const list = page.getByRole('list', { name: 'Notifications' });
  await expect(list.getByRole('listitem')).toHaveCount(2);
  await expect(list.getByText('Jordan Patel mentioned you on Write release notes')).toBeVisible();
  await shot('c6-inbox-filters');

  // Only mentions.
  const show = page.getByRole('group', { name: 'Show' });
  await show.getByRole('button', { name: 'Mentions' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await show.getByRole('button', { name: 'Everything' }).click();

  // Snooze the comment until tomorrow morning: it leaves the inbox and waits under Snoozed.
  const comment = list.getByRole('listitem').filter({ hasText: 'commented' });
  await comment.hover();
  await comment.getByRole('button', { name: /^Snooze/ }).click();
  await expect(page.getByRole('menuitem', { name: /Tomorrow morning/ })).toBeVisible();
  await shot('c6-inbox-snooze-menu');
  await page.getByRole('menuitem', { name: /Tomorrow morning/ }).click();
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await page.getByRole('tab', { name: 'Snoozed' }).click();
  const snoozed = list.getByRole('listitem');
  await expect(snoozed).toHaveCount(1);
  await snoozed.hover();
  await expect(snoozed.getByText(/^Back /)).toBeVisible();
  await shot('c6-inbox-snoozed');
  await snoozed.getByRole('button', { name: 'Unsnooze' }).click();
  await expect(page.getByText('Nothing snoozed')).toBeVisible();
  await page.getByRole('tab', { name: 'All' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(2);

  // From the keyboard: j / k (or ↓ / ↑) move, e marks read, s opens the snooze menu.
  // Rows are found by what they say; the newest-first order is the server's.
  const items = list.getByRole('listitem');
  const mention = items.filter({ hasText: 'mentioned you' }).getByRole('link');
  const commented = items.filter({ hasText: 'commented' });
  await expect(commented.getByLabel('Unread')).toBeVisible();
  const firstIsComment = (await items.nth(0).textContent())!.includes('commented');
  await page.keyboard.press('j');
  await expect(items.nth(0).getByRole('link')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(items.nth(1).getByRole('link')).toBeFocused();
  await page.keyboard.press('k');
  await expect(items.nth(0).getByRole('link')).toBeFocused();
  if (!firstIsComment) await page.keyboard.press('j');
  await expect(commented.getByRole('link')).toBeFocused();
  await page.keyboard.press('e');
  await expect(commented.getByLabel('Unread')).toHaveCount(0);
  await page.keyboard.press('s');
  await expect(page.getByRole('menuitem', { name: /Tomorrow morning/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(mention).toBeVisible();
  await expect(page.getByText(/to move · .*Enter.* to open/)).toBeVisible();
});

test('chats in a channel, replies in a thread and turns a message into a task', async () => {
  await page.getByRole('navigation', { name: 'Apps' }).getByRole('link', { name: /^Chat/ }).click();
  await expect(page.getByText('Start a conversation')).toBeVisible();
  await page.getByRole('button', { name: 'New channel' }).first().click();
  const create = page.getByRole('dialog', { name: 'New channel' });
  await create.getByLabel('Name').fill('Release Train');
  await expect(create.getByText('Will be created as #release-train')).toBeVisible();
  await create.getByRole('button', { name: 'Create' }).click();
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name: 'Welcome to #release-train' })).toBeVisible();

  const composer = page.getByRole('combobox', { name: 'Message #release-train' });
  await composer.fill('Ship the **release notes** <img src=x onerror=alert(1)>');
  await composer.press('Enter');
  const message = page.getByRole('log', { name: 'Messages in #release-train' }).getByRole('article').filter({ hasText: 'Ship the release notes' });
  await expect(message.locator('strong')).toHaveText('release notes');
  await expect(message.locator('img')).toHaveCount(0);

  await message.hover();
  await message.getByRole('button', { name: 'Reply in thread' }).click();
  const thread = page.getByRole('complementary', { name: 'Thread' });
  await thread.getByRole('combobox', { name: 'Reply…' }).fill('On it');
  await thread.getByRole('combobox', { name: 'Reply…' }).press('Enter');
  await expect(thread.getByRole('log', { name: 'Replies' }).getByText('On it')).toBeVisible();
  await expect(thread.getByRole('combobox', { name: 'Reply…' })).toHaveValue('');
  await expect(message.getByRole('button', { name: /1 reply/ })).toBeVisible();

  await message.hover();
  await message.getByRole('button', { name: 'Create task' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create task from message' });
  await dialog.getByRole('button', { name: 'Create task' }).click();
  await expect(page).toHaveURL(/[?&]task=[0-9a-f-]{36}/);
  // The new task says where it came up in chat: here, the "created" line in the thread.
  await page.getByRole('tab', { name: /^Chat/ }).click();
  await expect(page.getByRole('list', { name: 'Chat messages about this task' }).getByRole('listitem')).toContainText(['release-train']);
  await page.keyboard.press('Escape');
  await expect(thread.getByText(/created/)).toBeVisible();
  await thread.getByRole('button', { name: 'Close thread' }).click();
  await expect(thread).toBeHidden();

  // @ suggests people; the message shows the name, never the stored id.
  await composer.fill('Thanks @Da');
  await page.getByRole('listbox', { name: 'People' }).getByRole('option', { name: /Dana Reyes/ }).click();
  await expect(composer).toHaveValue('Thanks @Dana Reyes ');
  await composer.press('Enter');
  const mention = page.getByRole('log', { name: 'Messages in #release-train' }).getByRole('article').filter({ hasText: 'Thanks' });
  await expect(mention).toContainText('Thanks @Dana Reyes');
  await expect(mention).not.toContainText('@{');

  // Quick reactions toggle on and off.
  await mention.hover();
  await mention.getByRole('button', { name: 'Add reaction' }).click();
  await page.getByRole('button', { name: 'React with 🎉' }).click();
  const party = mention.getByRole('button', { name: '🎉 1, including you' });
  await expect(party).toHaveAttribute('aria-pressed', 'true');
  await party.click();
  await expect(mention.getByRole('list', { name: 'Reactions' })).toHaveCount(0);

  // Search finds messages by the start of their words and opens the hit.
  await page.getByRole('button', { name: 'Search messages ( / )' }).click();
  const search = page.getByRole('combobox', { name: 'Search messages' });
  await search.fill('relea not');
  const hit = page.getByRole('listbox', { name: 'Results' }).getByRole('option').first();
  await expect(hit).toContainText('release notes');
  await expect(hit.locator('mark').first()).toHaveText('release');
  await search.press('Enter');
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}\?thread=/);

  // Attach an image: it uploads, gets checked, and shows in the message once sent.
  await page.getByRole('button', { name: 'Close thread' }).click();
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64').subarray(8)]);
  await page.locator('section[aria-label="#release-train"] input[type="file"]').setInputFiles({ name: 'diagram.png', mimeType: 'image/png', buffer: png });
  const pending = page.getByRole('list', { name: 'Files to send' });
  await expect(pending.getByText(/B$/)).toBeVisible();
  await composer.press('Enter');
  await expect(pending).toHaveCount(0);
  const image = page.getByRole('log', { name: 'Messages in #release-train' }).getByRole('img', { name: 'diagram.png' });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBe(1);

  // The owner renames the channel and gives it a topic.
  await page.getByRole('button', { name: 'Channel options' }).click();
  await page.getByRole('menuitem', { name: 'Edit name and topic' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit channel' });
  await edit.getByLabel('Name').fill('Release Crew');
  await expect(edit.getByText('Will be saved as #release-crew')).toBeVisible();
  await edit.getByLabel('Topic').fill('Ship notes every Friday');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit).toBeHidden();
  await expect(page.getByRole('heading', { name: 'release-crew', level: 2 })).toBeVisible();
  await expect(page.getByText('· Ship notes every Friday')).toBeVisible();

  // Anyone who can read it can take the history with them.
  await page.getByRole('button', { name: 'Channel options' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Export history' }).click()]);
  expect(download.suggestedFilename()).toMatch(/^release-crew-\d{4}-\d{2}-\d{2}\.md$/);
  const exported = readFileSync((await download.path())!, 'utf8');
  expect(exported).toContain('# #release-crew');
  expect(exported).toContain('📎 diagram.png');
});

test('starts a huddle from a channel, keeps it in a dock across pages, and leaves', async () => {
  test.skip(!LIVEKIT_BINARY, 'Set E2E_LIVEKIT_BINARY to a livekit-server binary to test calls');
  await page.getByRole('navigation', { name: 'Apps' }).getByRole('link', { name: /^Chat/ }).click();
  await page.getByRole('navigation', { name: 'Conversations' }).getByRole('button', { name: /release-crew/ }).click();
  await page.getByRole('button', { name: 'Start a huddle' }).click();
  const lobby = page.getByRole('dialog', { name: /Huddle in #release-crew/ });
  // The fake camera shows in the preview before anything is sent.
  await lobby.getByRole('button', { name: 'Camera off' }).click();
  await expect(lobby.locator('video')).toBeVisible();
  await lobby.getByRole('button', { name: 'Join' }).click();

  const dock = page.getByRole('region', { name: 'Huddle in #release-crew' });
  await expect(dock.getByRole('listitem', { name: 'Dana Reyes (you)' })).toBeVisible({ timeout: 15_000 });
  await expect(dock.locator('video')).toBeVisible();
  // LiveKit tells the API who's in; the channel list and chat show it.
  await expect(page.getByRole('navigation', { name: 'Conversations' }).getByLabel('Huddle: 1 in it')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('started a huddle')).toBeVisible();

  await dock.getByRole('button', { name: 'Mute' }).click();
  await expect(dock.getByRole('listitem', { name: 'Dana Reyes (you), muted' })).toBeVisible();
  // The call follows you around the app.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Docs' }).click();
  await expect(dock).toBeVisible();
  await dock.getByRole('button', { name: 'Fold the call' }).click();
  await expect(dock.getByRole('button', { name: 'Show the call' })).toBeVisible();
  await dock.getByRole('button', { name: 'Leave' }).click();
  await expect(dock).toHaveCount(0);

  // LiveKit closes the empty room and the line in chat says how it went.
  await page.getByRole('navigation', { name: 'Apps' }).getByRole('link', { name: /^Chat/ }).click();
  await page.getByRole('navigation', { name: 'Conversations' }).getByRole('button', { name: /release-crew/ }).click();
  await expect(page.getByText(/Huddle ended · .* · 1 person/)).toBeVisible({ timeout: 20_000 });
});

test('walks around the virtual office and into a meeting room', async () => {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Office' }).click();
  const floor = page.getByRole('application', { name: /Office floor/ });
  await expect(floor.getByRole('img', { name: 'Dana Reyes (you): Available' })).toBeVisible();
  // The focus area shows you as focused.
  await floor.locator('[data-tile][data-x="2"][data-y="9"]').click();
  await expect(floor.getByRole('img', { name: 'Dana Reyes (you): Focused' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Focused' }).getByText('Dana Reyes')).toBeVisible();
  // The same floor, isometric; arrow keys walk too.
  await page.getByRole('group', { name: 'Floor view' }).getByRole('button', { name: 'isometric' }).click();
  await floor.focus();
  await page.keyboard.press('ArrowRight');
  await floor.locator('[data-tile][data-x="14"][data-y="2"]').click();
  await expect(page.getByRole('status').filter({ hasText: 'You’re in Aurora.' })).toBeVisible();
  await page.getByRole('button', { name: 'Room chat' }).click();
  await expect(page.getByRole('heading', { name: 'room-aurora', level: 2 })).toBeVisible();
});

test('sets how long chat is kept, and chat says so', async () => {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Settings' }).click();
  await page.getByLabel('Keep chat for').selectOption('365');
  await page.getByRole('button', { name: 'Save' }).last().click();
  const confirm = page.getByRole('dialog', { name: 'Keep chat for 1 year?' });
  await expect(confirm).toContainText('deleted for everyone');
  await confirm.getByRole('button', { name: 'Delete older chat' }).click();
  await expect(page.getByText('Chat is kept for 1 year')).toBeVisible();
  await page.getByRole('navigation', { name: 'Apps' }).getByRole('link', { name: /^Chat/ }).click();
  await expect(page.getByText('Chat is kept for 1 year, then removed.')).toBeVisible();
});

test('switches the sidebar to the Minimal and Manager layouts', async () => {
  await page.getByRole('link', { name: 'Appearance' }).click();
  const presets = page.getByRole('radiogroup', { name: 'Sidebar layout' });
  const sidebar = page.getByRole('navigation', { name: 'Main' });
  await presets.getByRole('radio', { name: 'Minimal' }).click();
  await expect(sidebar.getByRole('link', { name: 'Members' })).toHaveCount(0);
  await expect(sidebar.getByRole('link', { name: 'Timesheets' })).toHaveCount(0);
  await expect(sidebar.getByRole('link', { name: 'My tasks' })).toBeVisible();
  // Manager: the people section comes before the projects. The save goes to the server in the
  // background; wait for it, or the reload below can come first.
  const saved = page.waitForResponse((response) => response.request().postData()?.includes('"sidebarPreset":"manager"') === true && response.ok());
  await presets.getByRole('radio', { name: 'Manager' }).click();
  await saved;
  await expect(sidebar.getByRole('link', { name: 'Members' })).toBeVisible();
  const order = await sidebar.locator('h3, [role="heading"], button, a').allInnerTexts();
  expect(order.findIndex((text) => /Directory|Time off/.test(text))).toBeLessThan(order.findIndex((text) => /Members/.test(text)));
  // Saved with the account, so it survives a reload.
  await page.reload();
  await expect(page.getByRole('radiogroup', { name: 'Sidebar layout' }).getByRole('radio', { name: 'Manager' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('radiogroup', { name: 'Sidebar layout' }).getByRole('radio', { name: 'Default' }).click();
  await expect(sidebar.getByRole('link', { name: 'Timesheets' })).toBeVisible();
});

test('fits a phone: bottom tabs, a menu drawer and a bottom-sheet new task', async () => {
  const desktop = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 844 });
  try {
    const tabs = page.getByRole('navigation', { name: 'Main sections' });
    await tabs.getByRole('link', { name: 'My tasks' }).click();
    await expect(page.getByRole('heading', { name: 'My tasks', level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

    // The sidebar slides in from the menu button, and closes when you go somewhere.
    await page.getByRole('button', { name: 'Open menu' }).click();
    const drawer = page.getByRole('dialog', { name: 'Menu' });
    await expect(drawer).toBeVisible();
    // A swipe to the left puts it away again.
    await swipe(drawer, -160, 0);
    await expect(drawer).toBeHidden();
    await page.getByRole('button', { name: 'Open menu' }).click();
    await expect(drawer).toBeVisible();
    await drawer.getByRole('link', { name: 'Docs' }).first().click();
    await expect(drawer).toBeHidden();
    await expect(page).toHaveURL(/\/docs/);

    // New task opens as a sheet along the bottom edge.
    await tabs.getByRole('button', { name: 'New task' }).click();
    const sheet = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Create Task' }) });
    await expect(sheet).toBeVisible();
    // Polled: the sheet slides up into place.
    await expect.poll(async () => sheet.boundingBox().then((box) => box && [Math.round(box.y + box.height), Math.round(box.width)])).toEqual([844, 390]);
    // Swiping it down closes it.
    await swipe(sheet, 0, 200);
    await expect(sheet).toBeHidden();
  } finally {
    await page.setViewportSize(desktop);
  }
  await expect(page.getByRole('navigation', { name: 'Main sections' })).toBeHidden();
});

/** A one-finger swipe across an element, as touch events (F1 gestures). */
async function swipe(target: Locator, dx: number, dy: number): Promise<void> {
  const box = (await target.boundingBox())!;
  const x = box.x + box.width / 2;
  // Near the top edge: where a bottom sheet's grab handle is.
  const y = box.y + 14;
  const at = (px: number, py: number) => [{ identifier: 1, clientX: px, clientY: py }];
  await target.dispatchEvent('touchstart', { touches: at(x, y), changedTouches: at(x, y) });
  for (let step = 1; step <= 5; step++) {
    const px = x + (dx * step) / 5;
    const py = y + (dy * step) / 5;
    await target.dispatchEvent('touchmove', { touches: at(px, py), changedTouches: at(px, py) });
  }
  await target.dispatchEvent('touchend', { touches: [], changedTouches: at(x + dx, y + dy) });
}

/** The code an authenticator app would show now (RFC 6238). */
function totp(secret: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const char of secret.replace(/=+$/, '').toUpperCase()) bits += alphabet.indexOf(char).toString(2).padStart(5, '0');
  const key = Buffer.from(Array.from({ length: Math.floor(bits.length / 8) }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8), 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hmac = createHmac('sha1', key).update(counter).digest();
  const offset = hmac[hmac.length - 1]! & 0xf;
  return String((hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

test('turns two-step sign-in on with an authenticator code, and off again', async () => {
  await page.getByRole('button', { name: /Dana Reyes/ }).click();
  await page.getByRole('menuitem', { name: 'Security…' }).click();
  await page.getByLabel('Your password').fill('correct-horse-42');
  await page.getByRole('button', { name: 'Set up' }).click();
  await expect(page.getByRole('img', { name: 'QR code for your authenticator app' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Backup codes' }).getByRole('listitem')).toHaveCount(10);
  const secret = (await page.locator('code').first().innerText()).trim();
  await page.getByLabel(/Enter the 6-digit code/).fill(totp(secret));
  await page.getByRole('button', { name: 'Turn on' }).click();
  await expect(page.getByText('On: signing in asks for a code')).toBeVisible();

  // Turning it off gives the browser a new session and deletes the old one. A request that leaves
  // with the old cookie meanwhile is turned away, and that must not sign you out. The answer is held
  // back (after the server has swapped the session) while another page loads its data.
  const signIns: string[] = [];
  const onNavigate = (frame: Frame) => void (frame === page.mainFrame() && frame.url().includes('/sign-in') && signIns.push(frame.url()));
  page.on('framenavigated', onNavigate);
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/auth/two-factor/disable', async (route) => {
    // Sent from here, not with route.fetch(), which would give the browser the new cookie at once.
    const request = route.request();
    const headers = Object.fromEntries(Object.entries(await request.allHeaders()).filter(([name]) => !['host', 'connection', 'content-length', 'accept-encoding'].includes(name)));
    const response = await fetch(request.url(), { method: request.method(), headers, body: request.postData() });
    const body = Buffer.from(await response.arrayBuffer());
    await held;
    await route.fulfill({
      status: response.status,
      headers: { 'content-type': response.headers.get('content-type') ?? 'application/json', 'set-cookie': response.headers.getSetCookie().join('\n') },
      body,
    });
  });
  await page.getByLabel('Your password').fill('correct-horse-42');
  const disabled = page.waitForResponse('**/api/auth/two-factor/disable');
  await page.getByRole('button', { name: 'Turn off' }).click();
  // Sent while the answer is held, so with the old cookie.
  const turnedAway = page.waitForResponse('**/api/graphql');
  await page.getByRole('link', { name: 'Daily log' }).first().click();
  await turnedAway;
  release();
  await disabled;
  await page.unroute('**/api/auth/two-factor/disable');
  await expect(page).toHaveURL(/\/daily-log/);

  await page.getByRole('button', { name: /Dana Reyes/ }).click();
  await page.getByRole('menuitem', { name: 'Security…' }).click();
  await expect(page.getByRole('button', { name: 'Set up' })).toBeVisible();
  page.off('framenavigated', onNavigate);
  expect(signIns).toEqual([]);
});

test('starts an organization and puts the workspace in it', async () => {
  const workspace = /\/w\/([0-9a-f-]+)/.exec(page.url())![1];
  await page.getByRole('button', { name: /Dana Reyes/ }).first().click();
  await page.getByRole('menuitem', { name: 'Organizations…' }).click();
  await page.getByLabel('Name').fill('Northwind Group');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('heading', { name: 'Northwind Group' })).toBeVisible();
  await expect(page.getByText('No workspaces yet.')).toBeVisible();
  await page.getByRole('tab', { name: 'People' }).click();
  await expect(page.getByRole('list', { name: 'People in this organization' }).getByText('Dana Reyes')).toBeVisible();

  await page.goto(`/w/${workspace}/settings`);
  // A5: the workspace started in its own organization; it moves, it never leaves one.
  await page.getByLabel('Organization', { exact: true }).selectOption({ label: 'Northwind Group' });
  await page.getByRole('button', { name: 'Move to organization' }).click();
  await page.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(page.getByText('In Northwind Group.')).toBeVisible();

  await page.goto(`/w/${workspace}/organizations`);
  await page.getByRole('link', { name: /Northwind Group/ }).click();
  await expect(page.getByRole('list', { name: 'Workspaces in this organization' }).getByText('Northwind Studio')).toBeVisible();
  await page.getByRole('tab', { name: 'Activity' }).click();
  await expect(page.getByRole('list', { name: 'Organization activity' }).getByText('added a workspace')).toBeVisible();
  // Owners set up single sign-on on the Security tab.
  await page.getByRole('tab', { name: 'Security' }).click();
  await expect(page.getByText('Single sign-on')).toBeVisible();
  await expect(page.getByLabel('Email domain')).toBeVisible();
  await expect(page.getByLabel('Client secret')).toHaveAttribute('type', 'password');
});

test("won't require two-step sign-in of others until you have it yourself", async () => {
  const workspace = /\/w\/([0-9a-f-]+)/.exec(page.url())![1];
  await page.goto(`/w/${workspace}/settings`);
  await page.getByLabel('Require it of').selectOption({ label: 'People with admin rights' });
  await expect(page.getByText('Set up two-step sign-in for yourself first')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save', exact: true }).first()).toBeDisabled();
  await page.getByRole('link', { name: 'Open Security' }).click();
  await expect(page.getByRole('heading', { name: 'Security' })).toBeVisible();
});

test('connects GitHub from the Security page by going to GitHub', async () => {
  // The tests never reach GitHub: answer its authorize page with a stub and check where we were sent.
  await page.route('https://github.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>GitHub</title>' }));
  await page.getByRole('button', { name: 'Connect GitHub' }).click();
  await page.waitForURL(/^https:\/\/github\.com\/login\/oauth\/authorize/);
  const authorize = new URL(page.url());
  expect(authorize.searchParams.get('client_id')).toBe('e2e-github-client');
  expect(authorize.searchParams.get('state')).toBeTruthy();
  await page.unroute('https://github.com/**');
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Connect GitHub' })).toBeVisible();
});

test('adds a passkey on the Security page', async () => {
  // Chromium's virtual authenticator stands in for a fingerprint reader; it says the person was verified.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  await page.getByLabel('Name', { exact: true }).fill('Test laptop');
  await page.getByRole('button', { name: 'Add a passkey' }).click();
  await expect(page.getByRole('list', { name: 'Your passkeys' }).getByText('Test laptop')).toBeVisible();
});

test('signs out', async () => {
  await page.getByRole('button', { name: /Dana Reyes/ }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole('button', { name: 'Continue with GitHub' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign in with SSO' }).click();
  await expect(page.getByLabel('Work email for single sign-on')).toBeFocused();
});

test('explains a GitHub sign-in that could not join an existing account', async () => {
  await page.goto('/sign-in?error=account_not_linked');
  await expect(page.getByText('That email already has a TaskFlow account.')).toBeVisible();
});

test('signs back in with the passkey, without a password', async () => {
  await page.goto('/sign-in');
  await page.getByRole('button', { name: 'Sign in with a passkey' }).click();
  await expect(page).toHaveURL(/\/w\/[0-9a-f-]+/);
  const workspace = /\/w\/([0-9a-f-]+)/.exec(page.url())![1];
  await page.goto(`/w/${workspace}/security`);
  await page.getByRole('button', { name: 'Remove passkey Test laptop' }).click();
  await expect(page.getByRole('list', { name: 'Your passkeys' })).toHaveCount(0);
});

test('logged no browser errors along the way', () => {
  expect(consoleErrors).toEqual([]);
});
