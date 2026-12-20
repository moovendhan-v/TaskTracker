#!/usr/bin/env node
// Reusable demo-video recorder for TaskFlow. Drives the real app with Playwright, draws an on-screen
// cursor, records one clip per scene, then stitches them with ffmpeg.
//
//   node demo/record.mjs                record every scene and mix into demo/out/demo.mp4
//   node demo/record.mjs --scene 02     record only scenes whose id contains "02"
//   node demo/record.mjs --no-mix       record the takes but skip the ffmpeg step
//   node demo/record.mjs --list         list the scenes and exit
//
// Config is environment-driven — see demo/config.mjs and demo/README.md.
import { mkdirSync, rmSync } from 'node:fs';
import { cfg } from './config.mjs';
import { ensureAuth } from './auth.mjs';
import { launch, openScene, closeScene } from './lib/browser.mjs';
import { hasFfmpeg, mix } from './lib/mix.mjs';
import { scenes } from './scenes/index.mjs';

const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const opt = (f) => {
  const i = args.indexOf(f);
  return i >= 0 ? args[i + 1] : undefined;
};

if (has('--list')) {
  for (const s of scenes) console.log(`${s.id}\t${s.title}`);
  process.exit(0);
}

const only = opt('--scene');
const picked = only ? scenes.filter((s) => s.id.includes(only)) : scenes;
if (!picked.length) {
  console.error(`no scene matches "${only}"`);
  process.exit(1);
}

async function main() {
  await ensureAuth(cfg); // saves or reuses the session; the password is used only here

  rmSync(cfg.takesDir, { recursive: true, force: true });
  mkdirSync(cfg.takesDir, { recursive: true });

  const browser = await launch(cfg);
  const takes = [];
  try {
    for (const scene of picked) {
      process.stdout.write(`\u25b6 ${scene.id} — ${scene.title}\n`);
      const ctx = await openScene(browser, cfg);
      try {
        await scene.run(ctx.actor);
      } catch (error) {
        console.error(`  \u2716 scene failed: ${String(error.message).split('\n')[0]}`);
      }
      const take = await closeScene(ctx, cfg, scene.id);
      if (take) takes.push(take);
    }
  } finally {
    await browser.close();
  }

  if (has('--no-mix')) {
    console.log(`\n${takes.length} take(s) in ${cfg.takesDir}`);
    return;
  }
  if (!hasFfmpeg(cfg)) {
    console.warn(`\nffmpeg not found — skipping mix. ${takes.length} take(s) in ${cfg.takesDir}`);
    return;
  }
  const out = mix(cfg, takes);
  console.log(`\n\u2714 ${out}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
