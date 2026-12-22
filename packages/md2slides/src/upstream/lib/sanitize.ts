// Synced from md2-slides by scripts/sync-upstream.mjs. Do not edit here.
// TaskFlow addition: every HTML string the studio renders goes through DOMPurify (AGENTS.md rule 5),
// even where its source already sanitizes (Mermaid in strict mode, KaTeX without `trust`).
import DOMPurify from "dompurify";

/** A Mermaid diagram: SVG with its own <style>, and labels as HTML inside <foreignObject> (as Mermaid itself allows). */
export const sanitizeSvg = (svg: string): string =>
  DOMPurify.sanitize(svg, {
    USE_PROFILES: { svg: true, svgFilters: true, html: true },
    ADD_TAGS: ["style", "foreignObject"],
    HTML_INTEGRATION_POINTS: { foreignobject: true },
  });

/** KaTeX output: HTML with MathML and SVG glyphs. */
export const sanitizeMath = (html: string): string => DOMPurify.sanitize(html, { USE_PROFILES: { html: true, mathMl: true, svg: true } });
