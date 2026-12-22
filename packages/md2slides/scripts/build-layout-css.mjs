#!/usr/bin/env node
/**
 * md2slides' custom layouts are HTML styled with Tailwind, which md2slides generates in the slide
 * frame with the Tailwind Play CDN script. TaskFlow's CSP runs no third-party script, so this
 * generates the CSS for every built-in layout ahead of time instead; the frame then needs no
 * script at all. Run by sync-upstream.mjs; the output is committed.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const pkg = join(dirname(fileURLToPath(import.meta.url)), '..');
const data = join(pkg, 'src/upstream/data');
const read = (name) => JSON.parse(readFileSync(join(data, name), 'utf8'));
const layouts = [...read('code-templates.json'), ...read('community.generated.json').templates].map((t) => t.html ?? '').filter(Boolean);

// Inside the package, so `@import "tailwindcss"` resolves from its node_modules.
const work = join(pkg, '.layout-build');
rmSync(work, { recursive: true, force: true });
mkdirSync(work);
try {
  writeFileSync(join(work, 'layouts.html'), layouts.join('\n'));
  // The same theme md2slides hands the Play CDN (`tailwind.config` in domain/deck/custom-layout.ts).
  const colors = ['accent', 'fg', 'muted', 'bg', 'panel', 'rule', 'chip'].map((c) => `  --color-${c}: var(--${c});`).join('\n');
  writeFileSync(
    join(work, 'input.css'),
    `@import "tailwindcss" source(none);\n@source "./layouts.html";\n@custom-variant dark (&:where(.dark, .dark *));\n` +
      `@theme inline {\n${colors}\n  --font-head: var(--head);\n  --font-body: var(--body);\n  --font-mono: var(--mono);\n}\n`,
  );
  const cli = join(dirname(createRequire(join(pkg, 'package.json')).resolve('@tailwindcss/cli/package.json')), 'dist/index.mjs');
  const out = join(pkg, 'src/upstream/domain/deck/layouts.generated.css');
  execFileSync(process.execPath, [cli, '-i', join(work, 'input.css'), '-o', out, '--minify'], { cwd: work, stdio: 'inherit' });
  console.log(`layout styles for ${layouts.length} layouts → ${out}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
