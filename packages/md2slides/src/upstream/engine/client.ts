// Synced from md2-slides by scripts/sync-upstream.mjs. Do not edit here.
// TaskFlow override: the engine's WebAssembly is bundled by Vite and served from this origin.
import { createEngine, type SlideEngine } from "./engine";

const WASM_URL = new URL("./wasm/slide_engine_bg.wasm", import.meta.url).href;

let pending: Promise<SlideEngine> | null = null;

/** Load the engine once per tab; later calls share the same instance. */
export function loadEngine(): Promise<SlideEngine> {
  pending ??= import("./wasm/pkg/slide_engine").then(async (b) => {
    await b.default({ module_or_path: WASM_URL });
    return createEngine(b);
  });
  pending.catch(() => (pending = null));
  return pending;
}
