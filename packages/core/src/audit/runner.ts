import { AuditError } from "../errors.js";
import { logger } from "../observability/logger.js";
import type { AuditFinding, AuditResult } from "../types/audit.js";
import type { AuditCheck, AuditInput } from "./types.js";

/**
 * Runs every registered `AuditCheck` against the same `AuditInput`. Each check
 * is responsible for returning findings whose `pointsEarned` sums (over the
 * check's findings) does not exceed its `weight`. The site-level score is
 * `pointsEarned / pointsPossible * 100`, clamped to [0, 100].
 */
export async function runAudit(
  checks: readonly AuditCheck[],
  input: AuditInput,
): Promise<AuditResult> {
  const log = logger.child({ scanId: input.crawl.scanId });
  const allFindings: AuditFinding[] = [];
  const byCheck: Record<string, AuditFinding[]> = {};
  let pointsEarned = 0;
  let pointsPossible = 0;

  for (const check of checks) {
    pointsPossible += check.weight;
    try {
      const findings = await check.run(input);
      byCheck[check.id] = [...findings];
      allFindings.push(...findings);
      const earned = findings.reduce((acc, f) => acc + f.pointsEarned, 0);
      pointsEarned += Math.min(earned, check.weight);
      log.debug({ checkId: check.id, earned, weight: check.weight }, "audit: check complete");
    } catch (cause) {
      log.error({ checkId: check.id, err: cause }, "audit: check failed");
      const failure: AuditFinding = {
        checkId: check.id,
        severity: "fail",
        pointsEarned: 0,
        pointsPossible: check.weight,
        message: `Audit check '${check.id}' threw an error: ${(cause as Error).message}`,
        evidence: { error: String(cause) },
      };
      byCheck[check.id] = [failure];
      allFindings.push(failure);
      throw new AuditError(`Check ${check.id} failed`, check.id, cause);
    }
  }

  const score = pointsPossible > 0 ? Math.round((pointsEarned / pointsPossible) * 100) : 0;
  return {
    scanId: input.crawl.scanId,
    score: Math.max(0, Math.min(100, score)),
    pointsEarned,
    pointsPossible,
    findings: allFindings,
    byCheck,
  };
}
