// Synced from md2-slides by scripts/sync-upstream.mjs. Do not edit here.
// TaskFlow override: templates stay in this browser's Wasm store (no md2slides server route).
import { del, get, set } from "idb-keyval";
import { migrateAsync } from "../../lib/storage";
import type { SlideEngine } from "../../engine/engine";
import type { TemplateRepository } from "./types";
import { WasmTemplateRepository, type SnapshotStorage } from "./wasm-repository";

export type { TemplateRepository } from "./types";

const KEY = "md2slides:templates:v1";
const LEGACY_KEY = "slidewise:templates:v1";

export const indexedDbStorage: SnapshotStorage = {
  load: () => migrateAsync<Uint8Array>(KEY, LEGACY_KEY, { get, set, del }),
  save: (bytes) => set(KEY, bytes),
};

export function createTemplateRepository(engine: SlideEngine): TemplateRepository {
  return new WasmTemplateRepository(engine, typeof indexedDB === "undefined" ? undefined : indexedDbStorage);
}
