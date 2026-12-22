import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createEngine, type SlideEngine } from "./upstream/engine/engine";
import * as bindings from "./upstream/engine/wasm/pkg/slide_engine";

// The frame head inlines CSS through Vite's `?inline`; its content doesn't matter here.
vi.mock("./upstream/domain/deck/layout-styles", () => ({ LAYOUT_HEAD: "<style>/* layouts */</style>" }));

let engine: SlideEngine;

beforeAll(() => {
  bindings.initSync({ module: readFileSync(fileURLToPath(new URL("./upstream/engine/wasm/slide_engine_bg.wasm", import.meta.url))) });
  engine = createEngine(bindings);
});

describe("md2slides engine (synced WebAssembly)", () => {
  it("splits a deck into slides with titles, blocks and notes", () => {
    const deck = engine.parse("---\ntitle: Launch\naccent: #8b5cf6\n---\n^ Q3\n# Launch plan\n\n---\n\n## Why now\n\n:::cards cols=2\n- rocket | Fast | Ships in a day\n- shield | Safe | Reviewed\n:::\n\nNote: mention the beta");
    expect(deck.meta.title).toBe("Launch");
    expect(deck.slides.map((s) => s.title)).toEqual(["Launch plan", "Why now"]);
    expect(deck.slides[0]!.kicker).toBe("Q3");
    expect(deck.slides[1]!.groups.flat().some((b) => b.type === "cards")).toBe(true);
    expect(deck.slides[1]!.notes).toContain("mention the beta");
  });

  it("reports problems instead of throwing on broken Markdown", () => {
    const deck = engine.parse(":::cards\n- unterminated");
    expect(deck.slides.length).toBeGreaterThan(0);
  });
});

describe("custom layout frame", () => {
  it("runs no script and loads nothing from a CDN", async () => {
    const { customDocument } = await import("./upstream/domain/deck/custom-layout");
    const { buildLook, deckOptions } = await import("./upstream/domain/deck/look");
    const doc = customDocument('<h1 class="text-accent">{{title}}</h1>', { title: "<img src=x onerror=alert(1)>", kicker: "", body: "", image: "", code: "", items: [], notes: "" }, buildLook(deckOptions({})), (html, data) => engine.fillTemplate(html, data));
    expect(doc).not.toMatch(/<script/i);
    expect(doc).not.toMatch(/cdn\.|googleapis/);
  });
});
