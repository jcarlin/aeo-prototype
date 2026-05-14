import type { CrawlResult } from "../types/crawl.js";
import type { AuditFinding } from "../types/audit.js";
import type { ModelProvider } from "../llm/types.js";
import type { Vertical } from "../types/scan.js";

export interface AuditCheck {
  readonly id: string;
  readonly name: string;
  readonly weight: number;
  readonly run: (input: AuditInput) => Promise<readonly AuditFinding[]>;
}

export interface AuditInput {
  readonly crawl: CrawlResult;
  readonly modelProvider: ModelProvider;
  readonly vertical: Vertical;
}

export interface AuditResultInternal {
  readonly scanId: string;
  readonly score: number;
  readonly pointsEarned: number;
  readonly pointsPossible: number;
  readonly findings: readonly AuditFinding[];
  readonly byCheck: Readonly<Record<string, readonly AuditFinding[]>>;
}
