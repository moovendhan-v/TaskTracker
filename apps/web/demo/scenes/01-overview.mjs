// EXAMPLE SCENE — edit freely. Runs with the saved session, so it starts already signed in.
// `actor` gives you cursor-aware helpers: goto, moveTo, click, type, caption, wait, optional.
// Every scene module exports: id, title, and run(actor).
export const id = '01-overview';
export const title = 'Overview';

export async function run(actor) {
  await actor.goto('/');
  await actor.caption('Welcome to TaskFlow', 1800);

  // Glide the cursor across whatever primary nav items this instance has. Names vary, so each is
  // optional() — a missing one is skipped instead of failing the render.
  for (const name of ['Inbox', 'Home', 'Spaces', 'People', 'Settings']) {
    await actor.optional(`hover ${name}`, async () => {
      await actor.moveTo(actor.page.getByRole('link', { name, exact: true }));
      await actor.wait(500);
    });
  }

  await actor.caption('');
  await actor.wait(600);
}
