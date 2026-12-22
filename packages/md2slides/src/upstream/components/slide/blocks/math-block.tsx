// Synced from md2-slides by scripts/sync-upstream.mjs. Do not edit here.
"use client";

import { useEffect, useRef, useState } from "react";
import type { Block } from "../../../engine/types";
import { useBlockEnv } from "../render-context";
import { sanitizeMath } from "../../../lib/sanitize";

type KaTeXAPI = {
  renderToString(expr: string, opts: { displayMode: boolean; throwOnError: boolean; output: string }): string;
};

let katexPromise: Promise<KaTeXAPI> | null = null;

/** KaTeX is bundled with TaskFlow; its stylesheet ships with the studio styles. */
function loadKaTeX(): Promise<KaTeXAPI> {
  katexPromise ??= import("katex").then((m) => m.default as unknown as KaTeXAPI);
  return katexPromise;
}

/** Renders a :::math block — block-display LaTeX via KaTeX. */
export function MathBlock({ block }: { block: Block }) {
  const { look } = useBlockEnv();
  const latex = (block.text ?? block.rows?.join("\n") ?? "").trim();
  const displayMode = (block.args?.style ?? "block") !== "inline";
  const [html, setHtml] = useState<string>("");
  const [error, setError] = useState<string>("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!latex) return;
    setError("");
    loadKaTeX()
      .then((katex) => {
        try {
          const out = katex.renderToString(latex, {
            displayMode,
            throwOnError: true,
            output: "html",
          });
          setHtml(out);
        } catch (e) {
          setError(String(e).replace(/^.*?:/, "").trim());
        }
      })
      .catch((e: Error) => setError(e.message));
  }, [latex, displayMode]);

  if (error) {
    return (
      <div
        style={{
          padding: "1.8cqw 2.2cqw",
          borderRadius: look.r,
          background: "rgba(248,113,113,.08)",
          boxShadow: "inset 0 0 0 1px rgba(248,113,113,.3)",
          fontFamily: look.mono,
          fontSize: "1.3cqw",
          color: "#f87171",
        }}
      >
        ⚠ LaTeX error: {error}
      </div>
    );
  }

  if (!html) {
    return (
      <div style={{ height: "6cqw", display: "grid", placeItems: "center", color: look.muted, fontSize: "1.3cqw" }}>
        Rendering math…
      </div>
    );
  }

  return (
    <div
      ref={ref}
      className="m2s-math"
      style={{
        display: "flex",
        justifyContent: "center",
        padding: displayMode ? "1.5cqw 0" : "0",
        fontSize: displayMode ? "2.4cqw" : "inherit",
        color: look.fg,
        overflowX: "auto",
      }}
      // KaTeX output is sanitized server-side; no scripts.
      dangerouslySetInnerHTML={{ __html: sanitizeMath(html) }}
    />
  );
}
