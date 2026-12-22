# @taskflow/md2slides

md2slides' studio, slide renderer and engine, so a TaskFlow doc can be edited and presented as
slides that look exactly as they do on [md2slides](https://md2slides.cybertechmind.com).

- `src/upstream/` is **synced** from [moovendhan-v/md2-slides](https://github.com/moovendhan-v/md2-slides)
  at the commit in `UPSTREAM.json`. Don't edit it by hand.
- `overrides/` holds TaskFlow's versions of a few upstream files (decks are TaskFlow docs, not
  GitHub files; no md2slides AI or sign-in) and TaskFlow's additions (edit modes, portal, sanitizing).
- `scripts/sync-upstream.mjs` lists the small checked patches applied to upstream files. Each must
  match exactly once, so a sync fails loudly when md2slides changes the code a patch relies on.
- `src/studio.tsx` is the component the docs editor uses: `<SlideStudio value onChange … />`.

## Updating from md2slides

```bash
git clone https://github.com/moovendhan-v/md2-slides /tmp/md2-slides
pnpm --filter @taskflow/md2slides sync /tmp/md2-slides
pnpm --filter @taskflow/md2slides build && pnpm --filter @taskflow/md2slides test
```

Review the diff of `src/upstream` and `UPSTREAM.json` like any dependency update.

## How it fits TaskFlow's security rules

- **CSP**: the engine is WebAssembly bundled from this origin (`script-src 'wasm-unsafe-eval'`);
  Phosphor icons, KaTeX and Mermaid are bundled, so nothing loads from a CDN.
- **Custom layouts** (md2slides' HTML + Tailwind layouts) use Tailwind CSS generated at sync time
  (`scripts/build-layout-css.mjs`) instead of the Tailwind Play CDN script, inside an iframe
  sandboxed without scripts. Only the built-in catalog's layouts are available; slot values are
  HTML-escaped by the engine.
- **HTML sinks**: Mermaid SVG (strict mode) and KaTeX output also go through DOMPurify
  (`overrides/lib/sanitize.ts`).
