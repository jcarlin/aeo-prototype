import { V1_CHECKS } from "@aeo/core/audit/checks";
import { runAudit } from "@aeo/core/audit/runner";
import type { AuditInput } from "@aeo/core/audit/types";
import { BudgetExceededError } from "@aeo/core/errors";
import type { ModelProvider } from "@aeo/core/llm/types";
import { logger } from "@aeo/core/observability/logger";
import type { AuditResult } from "@aeo/core/types/audit";
import type { CrawlResult } from "@aeo/core/types/crawl";
import type { Vertical } from "@aeo/core/types/scan";

export interface AuditOrchestratorOptions {
  readonly crawl: CrawlResult;
  readonly vertical: Vertical;
  readonly modelProvider: ModelProvider;
  readonly budgetUsd?: number;
}

/**
 * v1 orchestrator: runs the deterministic `AuditCheck` registry against the
 * crawl result. The boundary is shaped so a Phase-2 implementation can swap in
 * a real Claude Agent SDK loop — by then, the SDK is the orchestrator and the
 * `AuditCheck` functions become MCP tool wrappers. For v1 the only LLM call
 * inside audit is an optional clarification step (mock or real), gated by
 * budget enforcement.
 *
 * Cost tracking: every model call is recorded via `provider.recordUsage`. If
 * `budgetUsd` is set, the orchestrator polls cumulative cost between steps and
 * throws `BudgetExceededError` if exceeded.
 */
export async function runAuditOrchestrator(opts: AuditOrchestratorOptions): Promise<AuditResult> {
  const log = logger.child({ scanId: opts.crawl.scanId, subagent: "audit" });
  log.info(
    { checks: V1_CHECKS.length, provider: opts.modelProvider.name },
    "audit: orchestrator start",
  );

  const input: AuditInput = {
    crawl: opts.crawl,
    modelProvider: opts.modelProvider,
    vertical: opts.vertical,
  };

  await enforceBudget(opts);
  const result = await runAudit(V1_CHECKS, input);
  await enforceBudget(opts);

  log.info(
    {
      score: result.score,
      pointsEarned: result.pointsEarned,
      pointsPossible: result.pointsPossible,
      findings: result.findings.length,
    },
    "audit: orchestrator complete",
  );
  return result;
}

async function enforceBudget(opts: AuditOrchestratorOptions): Promise<void> {
  if (opts.budgetUsd === undefined) return;
  const spent = await opts.modelProvider.totalCostUsd(opts.crawl.scanId as never);
  if (spent > opts.budgetUsd) {
    throw new BudgetExceededError(opts.crawl.scanId, opts.budgetUsd, spent);
  }
}
