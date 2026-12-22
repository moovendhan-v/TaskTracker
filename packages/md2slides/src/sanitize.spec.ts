// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { sanitizeMath, sanitizeSvg } from "./upstream/lib/sanitize";

describe("studio HTML sanitizing", () => {
  it("keeps a diagram's shapes and styles but drops scripts and handlers", () => {
    const out = sanitizeSvg('<svg onload="alert(1)"><style>.a{fill:red}</style><script>alert(2)</script><rect class="a" width="4" height="4"/><a href="javascript:alert(3)"><text>x</text></a></svg>');
    expect(out).toContain("<rect");
    expect(out).toContain(".a{fill:red}");
    expect(out).not.toMatch(/onload|<script|javascript:/);
  });

  it("keeps diagram labels Mermaid writes as HTML in a foreignObject", () => {
    const out = sanitizeSvg('<svg><g class="label"><foreignObject width="40" height="20"><div xmlns="http://www.w3.org/1999/xhtml"><span class="nodeLabel"><p>API</p></span><img src=x onerror="alert(1)"></div></foreignObject></g></svg>');
    expect(out).toContain("API");
    expect(out).not.toMatch(/onerror/);
  });

  it("keeps math markup but drops scripts", () => {
    const out = sanitizeMath('<span class="katex"><math><mi>x</mi></math><img src=x onerror="alert(1)"></span><script>alert(2)</script>');
    expect(out).toContain("<math>");
    expect(out).not.toMatch(/onerror|<script/);
  });
});
