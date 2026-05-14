import type { AuditResult } from "../types/audit.js";
import type { CrawlResult } from "../types/crawl.js";
import type { ArtifactRecord } from "../types/scan.js";

export interface ReportJson {
  readonly scanId: string;
  readonly toolVersion: string;
  readonly rubricVersion: string;
  readonly generatedAt: string;
  readonly domain: string;
  readonly vertical: string;
  readonly city: string;
  readonly cms: string;
  readonly cmsConfidence: number;
  readonly pagesCrawled: number;
  readonly jsOnlyPct: number;
  readonly score: number;
  readonly pointsEarned: number;
  readonly pointsPossible: number;
  readonly findings: AuditResult["findings"];
  readonly byCheck: AuditResult["byCheck"];
  readonly artifacts: readonly ArtifactRecord[];
}

export function buildReportJson(args: {
  crawl: CrawlResult;
  audit: AuditResult;
  vertical: string;
  city: string;
  artifacts: readonly ArtifactRecord[];
  toolVersion?: string;
  rubricVersion?: string;
}): ReportJson {
  return {
    scanId: args.crawl.scanId,
    toolVersion: args.toolVersion ?? "0.1.0",
    rubricVersion: args.rubricVersion ?? "1.0",
    generatedAt: new Date().toISOString(),
    domain: args.crawl.domain,
    vertical: args.vertical,
    city: args.city,
    cms: args.crawl.cms.name,
    cmsConfidence: args.crawl.cms.confidence,
    pagesCrawled: args.crawl.pages.length,
    jsOnlyPct: args.crawl.jsOnlyPct,
    score: args.audit.score,
    pointsEarned: args.audit.pointsEarned,
    pointsPossible: args.audit.pointsPossible,
    findings: args.audit.findings,
    byCheck: args.audit.byCheck,
    artifacts: args.artifacts,
  };
}
