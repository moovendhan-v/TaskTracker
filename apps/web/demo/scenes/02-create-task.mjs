// EXAMPLE SCENE — edit freely. Shows a real interaction (create a task) using this app's own
// selectors; see apps/web/e2e/workspace-journey.spec.ts for many more. Each step is optional() so a
// fresh/empty instance (no space or list yet) won't fail the whole render — adjust to your fixtures.
export const id = '02-create-task';
export const title = 'Create a task';

export async function run(actor) {
  const page = actor.page;
  await actor.caption('Create a task', 1500);

  await actor.optional('open a list', async () => {
    const list = page.getByRole('link').filter({ hasText: /plan|list|tasks|launch/i }).first();
    await actor.click(list);
  });

  await actor.optional('add a task', async () => {
    await actor.click(page.getByRole('button', { name: 'Add task' }).first());
    await actor.type(page.getByLabel('New task name'), 'Record the launch demo');
    await page.keyboard.press('Enter');
    await actor.wait(900);
  });

  await actor.caption('');
  await actor.wait(500);
}
