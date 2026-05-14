import { BudgetExceededError } from "../errors.js";
import type { ScanId } from "../types/scan.js";
import type { ModelProvider } from "./types.js";

/**
 * Poll the provider's cumulative LLM spend for `scanId` and throw
 * {@link BudgetExceededError} when it exceeds `budgetUsd`. No-op if
 * `budgetUsd` is undefined (caller opted out of budget enforcement).
 *
 * Designed to be called between orchestrator steps; cheap enough to call
 * multiple times per scan.
 */
export async function enforceBudget(
  provider: ModelProvider,
  scanId: ScanId,
  budgetUsd: number | undefined,
): Promise<void> {
  if (budgetUsd === undefined) return;
  const spent = await provider.totalCostUsd(scanId);
  if (spent > budgetUsd) {
    throw new BudgetExceededError(scanId, budgetUsd, spent);
  }
}
