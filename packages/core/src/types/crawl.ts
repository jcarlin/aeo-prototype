import { z } from "zod";
import type { ScanId } from "./scan.js";

/** CMS fingerprint name, narrow union of every platform we have heuristics for. */
export const CmsNameSchema = z.enum([
  "wordpress",
  "wix",
  "squarespace",
  "webflow",
  "shopify",
  "ghl",
  "custom",
  "unknown",
]);
export type CmsName = z.infer<typeof CmsNameSchema>;

/**
 * Best-effort CMS detection result. `confidence` is in [0, 1]; `evidence`
 * is human-readable rule names that fired (used in HTML report + Airtable
 * notes).
 */
export interface CmsFingerprint {
  readonly name: CmsName;
  readonly confidence: number;
  readonly evidence: readonly string[];
}

/**
 * How much of a page's content is visible without running JavaScript.
 * - `static-sufficient` — static HTML carries ≥ 80% of rendered text.
 * - `js-enhanced` — between 40% and 80%, still readable but not full.
 * - `js-only` — under 40%, AI agents see an empty shell.
 */
export type PageRenderMode = "static-sufficient" | "js-enhanced" | "js-only";

/**
 * One crawled URL. `renderedHtml` is null if static was sufficient — the
 * crawler skips Playwright in that case. `staticTextLen` / `renderedTextLen`
 * are visible-text counts after stripping `<script>`, `<style>`, `<noscript>`.
 */
export interface CrawledPage {
  readonly url: string;
  readonly statusCode: number;
  readonly staticHtml: string;
  readonly renderedHtml: string | null;
  readonly staticTextLen: number;
  readonly renderedTextLen: number | null;
  readonly mode: PageRenderMode;
  readonly jsOnly: boolean;
  readonly renderMs: number | null;
  readonly fetchedAt: string;
}

/** One <url> entry from a sitemap.xml document. */
export interface SitemapEntry {
  readonly url: string;
  readonly lastmod?: string;
  readonly priority?: number;
}

/**
 * Output of the crawl stage. Consumed by audit checks and generators —
 * every downstream stage takes a `CrawlResult` rather than re-crawling.
 */
export interface CrawlResult {
  readonly scanId: ScanId;
  readonly domain: string;
  readonly homeUrl: string;
  readonly pages: readonly CrawledPage[];
  readonly robotsTxt: string | null;
  readonly sitemap: readonly SitemapEntry[] | null;
  readonly cms: CmsFingerprint;
  readonly jsOnlyPct: number;
}
