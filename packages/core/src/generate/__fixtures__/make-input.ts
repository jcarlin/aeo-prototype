import { InMemoryModelProvider } from "../../llm/in-memory-provider.js";
import type { AuditResult } from "../../types/audit.js";
import type { CrawlResult, CrawledPage } from "../../types/crawl.js";
import type { Policy, ScanId, Vertical } from "../../types/scan.js";
import type { GenerateInput } from "../types.js";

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

export function makeGenerateInput(overrides: Partial<GenerateInput> = {}): GenerateInput {
  const crawl = overrides.crawl ?? makeCrawlResult();
  const audit: AuditResult = overrides.audit ?? {
    scanId: crawl.scanId,
    score: 50,
    pointsEarned: 50,
    pointsPossible: 100,
    findings: [],
    byCheck: {},
  };
  return {
    crawl,
    audit,
    vertical: "plumber" as Vertical,
    city: "Austin, TX",
    policy: "allow-citations-block-training" as Policy,
    modelProvider: new InMemoryModelProvider(),
    ...overrides,
  };
}
