import { describe, expect, it } from "vitest";
import { InMemoryModelProvider } from "../../llm/in-memory-provider.js";
import type { CrawlResult } from "../../types/crawl.js";
import type { ScanId } from "../../types/scan.js";
import type { AuditInput } from "../types.js";
import robotsAiCheck from "./robots-ai.js";

function makeInput(robotsTxt: string | null): AuditInput {
  const crawl: CrawlResult = {
    scanId: "01TESTSCANID" as ScanId,
    domain: "example.com",
    homeUrl: "https://example.com",
    pages: [],
    robotsTxt,
    sitemap: null,
    cms: { name: "unknown", confidence: 0, evidence: [] },
    jsOnlyPct: 0,
  };
  return { crawl, modelProvider: new InMemoryModelProvider(), vertical: "plumber" };
}

describe("robots-ai check", () => {
  it("fails when OAI-SearchBot is disallowed", async () => {
    const robots = "User-agent: OAI-SearchBot\nDisallow: /\n\nUser-agent: *\nAllow: /\n";
    const findings = await robotsAiCheck.run(makeInput(robots));
    expect(findings).toHaveLength(1);
    expect(findings[0]?.severity).toBe("fail");
    expect(findings[0]?.message).toMatch(/OAI-SearchBot/);
  });

  it("fails (more severe) when Googlebot is disallowed", async () => {
    const robots = "User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nAllow: /\n";
    const findings = await robotsAiCheck.run(makeInput(robots));
    expect(findings[0]?.severity).toBe("fail");
    expect(findings[0]?.message).toMatch(/Googlebot/);
    expect(findings[0]?.pointsEarned).toBe(2);
  });

  it("warns when robots.txt is missing", async () => {
    const findings = await robotsAiCheck.run(makeInput(null));
    expect(findings[0]?.severity).toBe("warn");
  });

  it("passes when all search bots allowed and opt-out present", async () => {
    const robots = "User-agent: *\nAllow: /\n\nUser-agent: Google-Extended\nDisallow: /\n";
    const findings = await robotsAiCheck.run(makeInput(robots));
    expect(findings[0]?.severity).toBe("pass");
    expect(findings[0]?.pointsEarned).toBe(10);
  });
});
