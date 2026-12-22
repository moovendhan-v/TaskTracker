#!/usr/bin/env node
/**
 * Copies the md2slides studio from an md2-slides checkout into src/upstream, so TaskFlow renders
 * and edits decks with md2slides' own engine and components instead of an imitation.
 *
 *   node scripts/sync-upstream.mjs <path-to-md2-slides-checkout>
 *
 * Only the files the studio needs are copied: everything reachable from ENTRIES, minus the parts
 * TaskFlow replaces (EXCLUDE). Files in overrides/ take the place of the upstream file with the
 * same path. `@/` imports become relative, and UPSTREAM.json records the commit, so a later sync
 * is a reviewable diff. Never edit src/upstream by hand: change md2-slides, or add an override.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = join(here, '..');
const upstreamRoot = process.argv[2];
if (!upstreamRoot || !existsSync(join(upstreamRoot, 'src'))) {
  console.error('usage: node scripts/sync-upstream.mjs <path-to-md2-slides-checkout>');
  process.exit(1);
}
const upSrc = join(upstreamRoot, 'src');
const out = join(pkg, 'src/upstream');
const overrides = join(pkg, 'overrides');

/** What the studio is made of: the editor, presenter, new-slide gallery, customizer and deck parsing. */
const ENTRIES = [
  'features/editor/editor-view.tsx',
  'features/present/presenter.tsx',
  'features/present/print-root.tsx',
  'features/editor/new-slide-dialog.tsx',
  'features/customize/customize-panel.tsx',
  'app-shell/deck-context.tsx',
  'engine/provider.tsx',
  'hooks/use-presenter-keys.ts',
  'components/slide/slide-view.tsx',
];

/** md2slides' own GitHub sync, sign-in and AI: TaskFlow has its own storage, sharing and AI. */
const EXCLUDE = [/^services\/git\/(?!types\.ts$)/, /^services\/ai\//, /^services\/local-ai\//, /^workers\//];

/**
 * Small, checked edits to upstream files (applied before imports are rewritten). Each `find` must
 * match exactly once, so a sync fails loudly when md2-slides changes the code a patch relies on.
 */
const PATCHES = {
  // TaskFlow's edit-mode switch first in the toolbar; Raw/Components only matter in Markdown mode.
  'features/editor/editor-toolbar.tsx': [
    { find: 'import { useAi } from "@/stores/ai";\n', replace: 'import { HostToolbarStart, useStudioHost } from "@/app-shell/host";\n' },
    { find: /\n\s*<Tool icon="sparkle" label="AI"[^\n]*\n/, replace: '\n' },
    { find: '  const [stylesOpen, setStylesOpen] = useState(false);\n', replace: '  const [stylesOpen, setStylesOpen] = useState(false);\n  const host = useStudioHost();\n' },
    { find: '<StyleCatalogModal open={stylesOpen} onOpenChange={setStylesOpen} />\n', replace: '<StyleCatalogModal open={stylesOpen} onOpenChange={setStylesOpen} />\n      <HostToolbarStart />\n' },
    { find: '{(!narrow || pane === "editor") && (', replace: '{host.editMode === "markdown" && (!narrow || pane === "editor") && (' },
    // In "On slides" mode the slides are always shown, so the preview toggles go.
    { find: '      {narrow ? (', replace: '      {host.editMode === "slides" ? null : narrow ? (' },
    { find: '<span className="hidden px-2 font-mono text-xs text-zinc-500 md:inline">', replace: '<span className="hidden px-2 font-mono text-xs whitespace-nowrap text-zinc-500 md:inline">' },
  ],
  // A title click jumps to its line (Markdown) or renames it (On slides).
  'components/slide/slide-view.tsx': [{ find: 'title="Jump to source line"', replace: 'title="Edit title"' }],
  // The hint says what a click does in each mode.
  'features/editor/preview-pane.tsx': [
    { find: 'import { useEditRenderOpts } from "./use-edit-render-opts";\n', replace: 'import { useEditRenderOpts } from "./use-edit-render-opts";\nimport { useStudioHost } from "@/app-shell/host";\n' },
    {
      find: '<span className="flex-1">Click any block to restyle it · click a title to jump to its line</span>',
      replace: '<span className="flex-1">{useStudioHost().editMode === "slides" ? "Click any block to edit or restyle it · click a title to rename it" : "Click any block to restyle it · click a title to jump to its line"}</span>',
    },
  ],
  // "On slides" mode hides the Markdown and always shows the slides.
  'features/editor/editor-view.tsx': [
    { find: 'import { SyntaxPanel } from "./syntax-panel";\n', replace: 'import { SyntaxPanel } from "./syntax-panel";\nimport { HostTitleEditor, useStudioHost } from "@/app-shell/host";\n' },
    {
      find: '  const showEditor = !narrow || pane === "editor";\n  const showPreview = narrow ? pane === "preview" : previewOn;\n',
      replace: '  const { editMode } = useStudioHost();\n  const showEditor = editMode === "markdown" && (!narrow || pane === "editor");\n  const showPreview = editMode === "slides" || (narrow ? pane === "preview" : previewOn);\n',
    },
    { find: '      <BlockPicker />\n', replace: '      <BlockPicker />\n      <HostTitleEditor />\n' },
  ],
  // Marks the Markdown textarea, so TaskFlow can keep your caret in place when someone else edits.
  'features/editor/markdown-editor.tsx': [{ find: '        <textarea\n          ref={ta}\n', replace: '        <textarea\n          data-m2s-source=""\n          ref={ta}\n' }],
  // The block dialog also edits the block's text.
  'features/editor/block-picker.tsx': [
    { find: '        </DialogHeader>\n', replace: '        </DialogHeader>\n        <HostBlockText key={pick.line} block={pick} />\n' },
    { find: /\nexport function BlockPicker/, replace: '\nimport { HostBlockText } from "@/app-shell/host";\n\nexport function BlockPicker' },
  ],
  // Print rules only while the deck's print root is on the page (they would blank TaskFlow's own printing).
  'styles/motion.css': [
    { find: '  html, body { margin: 0', replace: '  html:has(body > [data-print-root]), body:has(> [data-print-root]) { margin: 0' },
    { find: '  body > *:not([data-print-root])', replace: '  body:has(> [data-print-root]) > *:not([data-print-root])' },
  ],
  'components/ui/dialog.tsx': [
    { find: 'from "@/lib/utils"', replace: 'from "@/lib/utils"\nimport { portalRoot } from "@/app-shell/portal"' },
    { find: '<DialogPrimitive.Portal data-slot="dialog-portal" {...props} />', replace: '<DialogPrimitive.Portal data-slot="dialog-portal" container={portalRoot()} {...props} />' },
  ],
  'components/ui/dropdown-menu.tsx': [
    { find: 'from "@/lib/utils"', replace: 'from "@/lib/utils"\nimport { portalRoot } from "@/app-shell/portal"' },
    { find: '<DropdownMenuPrimitive.Portal>', replace: '<DropdownMenuPrimitive.Portal container={portalRoot()}>' },
  ],
  'components/ui/popover.tsx': [
    { find: 'from "@/lib/utils"', replace: 'from "@/lib/utils"\nimport { portalRoot } from "@/app-shell/portal"' },
    { find: '<PopoverPrimitive.Portal>', replace: '<PopoverPrimitive.Portal container={portalRoot()}>' },
  ],
  'components/ui/tooltip.tsx': [
    { find: 'from "@/lib/utils"', replace: 'from "@/lib/utils"\nimport { portalRoot } from "@/app-shell/portal"' },
    { find: '<TooltipPrimitive.Portal>', replace: '<TooltipPrimitive.Portal container={portalRoot()}>' },
  ],
  // Rendered diagrams and math go through DOMPurify.
  'components/slide/blocks/mermaid-block.tsx': [
    { find: 'import { useBlockEnv } from "../render-context";\n', replace: 'import { useBlockEnv } from "../render-context";\nimport { sanitizeSvg } from "@/lib/sanitize";\n' },
    { find: '__html: state.svg }', replace: '__html: sanitizeSvg(state.svg) }' },
  ],
  // KaTeX comes from the bundle (CSP allows scripts from this origin only).
  'components/slide/blocks/math-block.tsx': [
    { find: 'import { useBlockEnv } from "../render-context";\n', replace: 'import { useBlockEnv } from "../render-context";\nimport { sanitizeMath } from "@/lib/sanitize";\n' },
    { find: '__html: html }', replace: '__html: sanitizeMath(html) }' },
    {
      find: /\/\/ KaTeX version pinned[\s\S]*?\n {2}return katexPromise;\n\}\n/,
      replace:
        'type KaTeXAPI = {\n  renderToString(expr: string, opts: { displayMode: boolean; throwOnError: boolean; output: string }): string;\n};\n\n' +
        'let katexPromise: Promise<KaTeXAPI> | null = null;\n\n' +
        '/** KaTeX is bundled with TaskFlow; its stylesheet ships with the studio styles. */\n' +
        'function loadKaTeX(): Promise<KaTeXAPI> {\n  katexPromise ??= import("katex").then((m) => m.default as unknown as KaTeXAPI);\n  return katexPromise;\n}\n',
    },
  ],
  // Custom layouts render with Tailwind styles generated at sync time, so their frame runs no script.
  // No scripts run in it; it keeps TaskFlow's origin only so it can load the bundled icon font.
  'components/slide/custom-layout.tsx': [{ find: 'sandbox="allow-scripts"', replace: 'sandbox="allow-same-origin"' }],
  'domain/deck/custom-layout.ts': [
    { find: 'import type { Look } from "./look";\n', replace: 'import type { Look } from "./look";\nimport { LAYOUT_HEAD } from "./layout-styles";\n' },
    {
      find: / {4}`<script src="https:\/\/cdn\.tailwindcss\.com">[\s\S]*?regular\/style\.css">` \+\n/,
      replace: '    LAYOUT_HEAD +\n',
    },
    { find: '<script>${CAPTURE}${close}', replace: '' },
  ],
};

/** Edits every file needs: the `cn` helper lives in lib/utils here, and there are no Node types. */
const GLOBAL_PATCHES = [
  { find: /from "cn"/g, replace: 'from "@/lib/utils"' },
  { find: /\bNodeJS\.Timeout\b/g, replace: 'ReturnType<typeof setTimeout>' },
];

function applyPatches(path, text) {
  for (const { find, replace } of GLOBAL_PATCHES) text = text.replace(find, replace);
  for (const { find, replace } of PATCHES[path] ?? []) {
    const count = typeof find === 'string' ? text.split(find).length - 1 : (text.match(new RegExp(find.source, `${find.flags}g`)) ?? []).length;
    if (count !== 1) throw new Error(`${path}: patch expected one match for ${find}, found ${count}`);
    text = text.replace(find, () => replace);
  }
  return text;
}

const EXTENSIONS = ['.ts', '.tsx', '/index.ts', '/index.tsx', '.js', ''];

const isExcluded = (path) => EXCLUDE.some((pattern) => pattern.test(path));
const overrideOf = (path) => (existsSync(join(overrides, path)) ? join(overrides, path) : null);

function resolveImport(spec, from) {
  let base;
  if (spec.startsWith('@/')) base = spec.slice(2);
  else if (spec.startsWith('.')) base = normalize(join(dirname(from), spec));
  else return null;
  for (const ext of EXTENSIONS) {
    const candidate = base + ext;
    if (overrideOf(candidate) && ext !== '') return candidate;
    const full = join(upSrc, candidate);
    if (existsSync(full) && statSync(full).isFile()) return candidate;
  }
  return null;
}

const IMPORT = /((?:from|import)\s*\(?\s*)(["'])([^"']+)\2/g;

// Walk the import graph from the entries.
const files = new Set();
const stack = [...ENTRIES];
while (stack.length) {
  const path = stack.pop();
  if (files.has(path) || isExcluded(path)) continue;
  files.add(path);
  if (!/\.(ts|tsx)$/.test(path)) continue;
  const text = applyPatches(path, readFileSync(overrideOf(path) ?? join(upSrc, path), 'utf8'));
  for (const match of text.matchAll(IMPORT)) {
    const target = resolveImport(match[3], path);
    if (target && !files.has(target)) stack.push(target);
  }
}

// Write them out with relative imports.
rmSync(out, { recursive: true, force: true });
for (const path of [...files].sort()) {
  const source = overrideOf(path) ?? join(upSrc, path);
  const target = join(out, path);
  mkdirSync(dirname(target), { recursive: true });
  if (!/\.(ts|tsx)$/.test(path)) {
    copyFileSync(source, target);
    // Generated JavaScript (the engine's wasm-bindgen glue) comes with its type declarations.
    const types = source.replace(/\.js$/, '.d.ts');
    if (path.endsWith('.js') && existsSync(types)) copyFileSync(types, target.replace(/\.js$/, '.d.ts'));
    continue;
  }
  const text = applyPatches(path, readFileSync(source, 'utf8')).replace(IMPORT, (whole, lead, quote, spec) => {
    if (!spec.startsWith('@/')) return whole;
    const resolved = resolveImport(spec, path);
    if (!resolved) throw new Error(`${path}: cannot resolve ${spec}`);
    const ext = resolved.match(/\.(tsx?)$/)?.[0] ?? '';
    let rel = relative(dirname(path), resolved.slice(0, resolved.length - ext.length));
    if (!rel.startsWith('.')) rel = `./${rel}`;
    return `${lead}${quote}${rel}${quote}`;
  });
  writeFileSync(target, `// Synced from md2-slides by scripts/sync-upstream.mjs. Do not edit here.\n${text}`);
}

// The engine's compiled WebAssembly and the studio's styles.
mkdirSync(join(out, 'engine/wasm'), { recursive: true });
copyFileSync(join(upstreamRoot, 'public/wasm/slide_engine_bg.wasm'), join(out, 'engine/wasm/slide_engine_bg.wasm'));
mkdirSync(join(out, 'styles'), { recursive: true });
writeFileSync(join(out, 'styles/motion.css'), applyPatches('styles/motion.css', readFileSync(join(upSrc, 'styles/motion.css'), 'utf8')));

const commit = execFileSync('git', ['-C', upstreamRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const overridden = [...files].filter((path) => overrideOf(path)).sort();
writeFileSync(
  join(pkg, 'UPSTREAM.json'),
  `${JSON.stringify({ repository: 'https://github.com/moovendhan-v/md2-slides', commit, files: files.size, overridden }, null, 2)}\n`,
);
console.log(`synced ${files.size} files from md2-slides@${commit.slice(0, 7)} (${overridden.length} overridden)`);

// Styles for the custom layouts' script-free frame.
execFileSync(process.execPath, [join(here, 'build-layout-css.mjs')], { stdio: 'inherit' });
