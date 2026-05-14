import { z } from "zod";
import type { ScanId } from "./scan.js";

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

export interface CmsFingerprint {
  readonly name: CmsName;
  readonly confidence: number;
  readonly evidence: readonly string[];
}

export type PageRenderMode = "static-sufficient" | "js-enhanced" | "js-only";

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

export interface SitemapEntry {
  readonly url: string;
  readonly lastmod?: string;
  readonly priority?: number;
}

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
