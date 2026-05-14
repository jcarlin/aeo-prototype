import type { ModelProvider } from "../llm/types.js";
import type { AuditFinding } from "../types/audit.js";
import type { CrawlResult } from "../types/crawl.js";
import type { Vertical } from "../types/scan.js";

/**
 * One audit dimension (e.g. `robots-ai`, `js-render`). `weight` is the
 * maximum number of points the check can contribute to the 0–100 score;
 * the sum of every registered check's weight must equal 100. `run()` is
 * pure — no I/O outside the CrawlResult it receives.
 */
export interface AuditCheck {
  readonly id: string;
  readonly name: string;
  readonly weight: number;
  readonly run: (input: AuditInput) => Promise<readonly AuditFinding[]>;
}

/**
 * Inputs to one audit check run. `modelProvider` is provided so checks can
 * optionally consult the LLM for clarification, but most checks are
 * deterministic and never call it.
 */
export interface AuditInput {
  readonly crawl: CrawlResult;
  readonly modelProvider: ModelProvider;
  readonly vertical: Vertical;
}
