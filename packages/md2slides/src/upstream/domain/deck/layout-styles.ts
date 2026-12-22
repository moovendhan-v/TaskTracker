// Synced from md2-slides by scripts/sync-upstream.mjs. Do not edit here.
// TaskFlow addition: the <head> of a custom layout's frame. md2slides loads the Tailwind Play CDN,
// Google Fonts and Phosphor from CDNs there; TaskFlow inlines styles generated at sync time
// (scripts/build-layout-css.mjs) and the bundled Phosphor icon font, so the frame runs no script
// and loads nothing from third parties.
import phosphor from "@phosphor-icons/web/regular/style.css?inline";
import layouts from "./layouts.generated.css?inline";

export const LAYOUT_HEAD = `<style>${phosphor}</style><style>${layouts}</style>`;
