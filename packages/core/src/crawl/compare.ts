import * as cheerio from "cheerio";
import type { PageRenderMode } from "../types/crawl.js";

/**
 * Substrings whose presence in static HTML indicates a client-rendered shell.
 * Single source of truth: `crawl/site.ts` uses {@link findHydrationMarkers}
 * to decide whether to spend a Playwright render budget on a page; checks like
 * `audit/checks/js-render` read the resulting `RenderingClassification`.
 */
export const HYDRATION_MARKERS: readonly string[] = [
  "__NEXT_DATA__",
  "data-reactroot",
  "ng-version",
  "window.Wix",
  "Static.SQUARESPACE_CONTEXT",
  "data-wf-page",
  '<div id="root"',
  '<div id="__next"',
  '<div id="app"',
];

export interface RenderingClassification {
  readonly mode: PageRenderMode;
  readonly staticTextLen: number;
  readonly renderedTextLen: number;
  readonly textRatio: number;
  readonly hydrationMarkers: readonly string[];
  readonly isContentRich: boolean;
}

export function isContentRich(staticHtml: string): {
  rich: boolean;
  textLen: number;
  nodes: number;
} {
  const $ = cheerio.load(staticHtml);
  $("script, style, noscript").remove();
  const text = $("body").text().trim();
  const nodes = $("body *").filter((_, el) => $(el).text().trim().length > 20).length;
  return { rich: text.length > 1000 && nodes > 10, textLen: text.length, nodes };
}

export function visibleTextLen(html: string): number {
  const $ = cheerio.load(html);
  $("script, style, noscript").remove();
  return $("body").text().trim().length;
}

export function findHydrationMarkers(html: string): readonly string[] {
  return HYDRATION_MARKERS.filter((m) => html.includes(m));
}

export function compareRenderings(
  staticHtml: string,
  renderedHtml: string | null,
): RenderingClassification {
  const staticTextLen = visibleTextLen(staticHtml);
  const markers = findHydrationMarkers(staticHtml);
  const rich = isContentRich(staticHtml).rich;

  if (renderedHtml === null) {
    const mode: PageRenderMode = rich ? "static-sufficient" : "js-only";
    return {
      mode,
      staticTextLen,
      renderedTextLen: 0,
      textRatio: rich ? 1 : 0,
      hydrationMarkers: markers,
      isContentRich: rich,
    };
  }

  const renderedTextLen = visibleTextLen(renderedHtml);
  const textRatio = renderedTextLen > 0 ? staticTextLen / renderedTextLen : 0;

  let mode: PageRenderMode;
  if (textRatio >= 0.8) mode = "static-sufficient";
  else if (textRatio >= 0.4) mode = "js-enhanced";
  else mode = "js-only";

  return {
    mode,
    staticTextLen,
    renderedTextLen,
    textRatio,
    hydrationMarkers: markers,
    isContentRich: rich,
  };
}
