import { InMemoryModelProvider } from "../../../llm/in-memory-provider.js";
import type { CrawlResult, CrawledPage } from "../../../types/crawl.js";
import type { ScanId, Vertical } from "../../../types/scan.js";
import type { AuditInput } from "../../types.js";

export function makeCrawlResult(overrides: Partial<CrawlResult> = {}): CrawlResult {
  return {
    scanId: "01TESTSCANID" as ScanId,
    domain: "example.com",
    homeUrl: "https://example.com",
    pages: [],
    robotsTxt: null,
    sitemap: null,
    cms: { name: "unknown", confidence: 0, evidence: [] },
    jsOnlyPct: 0,
    ...overrides,
  };
}

export function makePage(overrides: Partial<CrawledPage> = {}): CrawledPage {
  return {
    url: "https://example.com/",
    statusCode: 200,
    staticHtml: "<!doctype html><html><body><h1>Home</h1></body></html>",
    renderedHtml: null,
    staticTextLen: 4,
    renderedTextLen: null,
    mode: "static-sufficient",
    jsOnly: false,
    renderMs: null,
    fetchedAt: "2026-05-14T00:00:00.000Z",
    ...overrides,
  };
}

export function makeAuditInput(overrides: Partial<CrawlResult> = {}): AuditInput {
  return {
    crawl: makeCrawlResult(overrides),
    modelProvider: new InMemoryModelProvider(),
    vertical: "plumber" satisfies Vertical,
  };
}
