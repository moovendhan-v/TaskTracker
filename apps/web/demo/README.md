# Demo-video recorder

A small, reusable pipeline that records a scripted product demo of TaskFlow by driving the **real
running app** with Playwright, drawing an on-screen cursor, capturing one video clip per "scene", and
stitching them together with ffmpeg. It reuses `@taskflow/web`'s existing Playwright — no new
dependency — so it runs the same on any machine or in CI.

## Why it's built this way

- **Saved session, not a scripted login.** `auth.mjs` signs in once and saves the browser session to
  `auth.json`; every scene reuses it. So scenes start already signed in, the password is needed only
  once, and it never appears on screen in a recording.
- **A drawn cursor + click ripple + caption bar.** Playwright's real pointer isn't visible in the
  recording, so `lib/cursor.mjs` injects a fake one that glides to each target.
- **Visible-element targeting.** `actor.click(...)` always resolves to the *visible* match and scrolls
  it into view first — the usual reason scripted demos click the wrong (hidden/off-screen) element.
- **One clip per scene, then ffmpeg.** Each scene records to its own `.webm`; `lib/mix.mjs`
  concatenates them to `demo.mp4` and samples one frame per second for a quick visual QA.

## Requirements

- The app running somewhere reachable (local dev, or a deployed URL).
- Playwright's Chromium: from `apps/web`, run `pnpm exec playwright install chromium` once.
- `ffmpeg` on `PATH` for the final mix (optional — without it you still get the per-scene clips).

## Usage

From `apps/web`:

```bash
# 1) point it at the app and give the one-time sign-in credentials
export TASKFLOW_DEMO_URL="https://taskflow.example.com"   # or http://localhost:5174
export TASKFLOW_DEMO_EMAIL="you@example.com"
export TASKFLOW_DEMO_PASSWORD="…"      # used only to create auth.json, never recorded

# 2) save the session once (writes demo/out/auth.json)
pnpm demo:auth

# 3) record every scene and mix to demo/out/demo.mp4
pnpm demo:record
```

Other commands:

```bash
pnpm demo:record -- --list          # list scenes
pnpm demo:record -- --scene 02      # record only scenes whose id contains "02"
pnpm demo:record -- --no-mix        # keep the per-scene takes, skip ffmpeg
```

Output lands in `demo/out/` (git-ignored): `takes/*.webm` (per scene), `demo.mp4` (final),
`frames/*.png` (QA stills).

## Customize it — the easy way (declarative scenes)

You don't need to write any Playwright code. A scene can be a plain **list of steps**: export `id`,
`title`, and a `steps` array, then list the module in `demo/scenes/index.mjs`. See
`demo/scenes/03-custom.mjs` — reorder, add, or remove lines to build your own demo.

```js
export const id = '03-custom';
export const title = 'My demo';
export const steps = [
  { goto: '/' },
  { caption: 'Welcome to TaskFlow', hold: 1800 },   // '' clears the caption
  { click: { role: 'link', name: 'Spaces' } },      // target: role/name
  { type: { label: 'Search tasks' }, text: 'launch' },
  { hover: { text: 'Launch plan' }, optional: true },// optional: skip if missing, don't fail
  { press: 'Enter' },
  { wait: 800 },
];
```

**Targets** (what to act on) — a string (CSS/text) or one of:
`{ role, name, exact }`, `{ label }`, `{ text }`, `{ placeholder }`, `{ testId }`, `{ css }`.

**Steps** (what to do): `{ goto }`, `{ caption, hold }`, `{ click }`, `{ hover }`,
`{ type, text, delay }`, `{ press }`, `{ wait }`. Add `optional: true` to any step to skip it (rather
than fail the whole render) when it doesn't apply to the current instance. Full reference:
`demo/lib/steps.mjs`.

## Writing scenes in code (full control)

For anything the step format can't express, a scene can instead export `run(actor)` and use the
helpers directly (see `01-overview.mjs`). Both styles can be mixed in the scene list. The `actor`
helpers:

| Call | Does |
| --- | --- |
| `actor.goto('/path')` | Navigate (absolute URLs allowed) and let the page settle |
| `actor.moveTo(target)` | Glide the cursor to the visible target, scrolling it into view |
| `actor.click(target)` | `moveTo` + a click ripple + click, then settle |
| `actor.type(target, text)` | Click, then type character by character (never for passwords) |
| `actor.caption(text, holdMs)` | Show/clear the bottom caption bar |
| `actor.wait(ms)` / `actor.settle()` | Pause / wait for network idle |
| `actor.optional(label, fn)` | Run a step that may not apply without failing the whole render |

`target` is a CSS string or a Playwright `Locator` (e.g. `actor.page.getByRole('button', { name: 'Add task' })`).
The two example scenes (`01-overview`, `02-create-task`) are meant to be edited for your own flow.

## Configuration (environment variables)

| Variable | Default | Purpose |
| --- | --- | --- |
| `TASKFLOW_DEMO_URL` | `http://localhost:5174` | App base URL |
| `TASKFLOW_DEMO_EMAIL` / `TASKFLOW_DEMO_PASSWORD` | — | One-time sign-in only |
| `TASKFLOW_DEMO_OUT` | `demo/out` | Output directory |
| `TASKFLOW_DEMO_AUTH` | `<out>/auth.json` | Saved session file |
| `TASKFLOW_DEMO_FILE` | `demo.mp4` | Final video name |
| `TASKFLOW_DEMO_WIDTH` / `TASKFLOW_DEMO_HEIGHT` | `1280` / `720` | Recording size |
| `TASKFLOW_DEMO_HEADLESS` | `true` | Set `false` to watch it run |
| `TASKFLOW_DEMO_SLOWMO` | `0` | Milliseconds between Playwright actions |
| `TASKFLOW_DEMO_IGNORE_TLS` | `true` | Accept the appliance's self-signed cert |
| `TASKFLOW_DEMO_FFMPEG` | `ffmpeg` | ffmpeg binary |

Sign-in selectors live in `demo/config.mjs` under `login` — update them there if the auth UI changes.
