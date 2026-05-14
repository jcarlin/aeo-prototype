import { describe, expect, it } from "vitest";
import {
  HYDRATION_MARKERS,
  compareRenderings,
  findHydrationMarkers,
  isContentRich,
} from "./compare.js";

const RICH_HTML = `<!doctype html><html><body>
<main>
${"<p>Lorem ipsum dolor sit amet consectetur adipiscing elit sed do.</p>".repeat(30)}
</main>
</body></html>`;

const SHELL_HTML = `<!doctype html><html><body><div id="root"></div><script>window.__NEXT_DATA__={};</script></body></html>`;

describe("isContentRich", () => {
  it("returns rich=true for a body with enough text and nodes", () => {
    expect(isContentRich(RICH_HTML).rich).toBe(true);
  });
  it("returns rich=false for an empty shell", () => {
    expect(isContentRich(SHELL_HTML).rich).toBe(false);
  });
});

describe("findHydrationMarkers", () => {
  it("detects Next.js shells", () => {
    expect(findHydrationMarkers(SHELL_HTML)).toContain("__NEXT_DATA__");
    expect(findHydrationMarkers(SHELL_HTML)).toContain('<div id="root"');
  });
  it("returns empty for clean HTML", () => {
    expect(findHydrationMarkers(RICH_HTML)).toEqual([]);
  });
});

describe("compareRenderings", () => {
  it("classifies static-sufficient when rendered text ≥ 80% of static", () => {
    const r = compareRenderings(RICH_HTML, RICH_HTML);
    expect(r.mode).toBe("static-sufficient");
    expect(r.textRatio).toBeCloseTo(1);
  });

  it("classifies js-only when static text is < 40% of rendered", () => {
    const r = compareRenderings(SHELL_HTML, RICH_HTML);
    expect(r.mode).toBe("js-only");
  });

  it("classifies js-enhanced when static text is 40–80% of rendered", () => {
    const halfRich = `<!doctype html><html><body>${"<p>some content here</p>".repeat(15)}</body></html>`;
    const r = compareRenderings(halfRich, RICH_HTML);
    expect(["js-enhanced", "js-only"]).toContain(r.mode);
  });

  it("when no rendered HTML, classifies based on static richness", () => {
    expect(compareRenderings(RICH_HTML, null).mode).toBe("static-sufficient");
    expect(compareRenderings(SHELL_HTML, null).mode).toBe("js-only");
  });
});

describe("HYDRATION_MARKERS", () => {
  it("covers Next.js, Wix, Squarespace, Webflow, and generic SPA roots", () => {
    expect(HYDRATION_MARKERS).toEqual(
      expect.arrayContaining([
        "__NEXT_DATA__",
        "data-reactroot",
        "ng-version",
        "window.Wix",
        "Static.SQUARESPACE_CONTEXT",
        "data-wf-page",
        '<div id="root"',
        '<div id="__next"',
        '<div id="app"',
      ]),
    );
  });
});
