import { describe, expect, it } from "vitest";
import { InMemoryModelProvider } from "../llm/in-memory-provider.js";
import type { AuditResult } from "../types/audit.js";
import type { CrawlResult } from "../types/crawl.js";
import type { ScanId } from "../types/scan.js";
import { robotsTxtGenerator } from "./robots-txt.js";

function makeInput(): {
  crawl: CrawlResult;
  audit: AuditResult;
  vertical: "plumber";
  city: string;
  policy: "allow-citations-block-training";
  modelProvider: InMemoryModelProvider;
} {
  const scanId = "01TESTSCANID" as ScanId;
  const crawl: CrawlResult = {
    scanId,
    domain: "acme.example.com",
    homeUrl: "https://acme.example.com",
    pages: [],
    robotsTxt: null,
    sitemap: [{ url: "https://acme.example.com/" }],
    cms: { name: "unknown", confidence: 0, evidence: [] },
    jsOnlyPct: 0,
  };
  const audit: AuditResult = {
    scanId,
    score: 0,
    pointsEarned: 0,
    pointsPossible: 100,
    findings: [],
    byCheck: {},
  };
  return {
    crawl,
    audit,
    vertical: "plumber",
    city: "Austin, TX",
    policy: "allow-citations-block-training",
    modelProvider: new InMemoryModelProvider(),
  };
}

describe("robots-txt generator (allow-citations-block-training)", () => {
  it("emits Allow rules for AI search bots", async () => {
    const out = await robotsTxtGenerator.generate(makeInput());
    expect(out.contentType).toBe("text/plain");
    expect(out.content).toMatch(/User-agent: OAI-SearchBot\s*\nAllow: \//);
    expect(out.content).toMatch(/User-agent: Claude-SearchBot\s*\nAllow: \//);
    expect(out.content).toMatch(/User-agent: PerplexityBot\s*\nAllow: \//);
  });

  it("emits Disallow rules for training crawlers", async () => {
    const out = await robotsTxtGenerator.generate(makeInput());
    expect(out.content).toMatch(/User-agent: GPTBot\s*\nDisallow: \//);
    expect(out.content).toMatch(/User-agent: ClaudeBot\s*\nDisallow: \//);
    expect(out.content).toMatch(/User-agent: CCBot\s*\nDisallow: \//);
  });

  it("emits opt-out tokens", async () => {
    const out = await robotsTxtGenerator.generate(makeInput());
    expect(out.content).toMatch(/User-agent: Google-Extended\s*\nDisallow: \//);
    expect(out.content).toMatch(/User-agent: Applebot-Extended\s*\nDisallow: \//);
  });

  it("emits Sitemap line when sitemap exists", async () => {
    const out = await robotsTxtGenerator.generate(makeInput());
    expect(out.content).toMatch(/^Sitemap: https:\/\/acme\.example\.com\/sitemap\.xml$/m);
  });

  it("emits two identical files on repeated generation (determinism)", async () => {
    const a = await robotsTxtGenerator.generate(makeInput());
    const b = await robotsTxtGenerator.generate(makeInput());
    expect(a.content).toEqual(b.content);
  });
});
