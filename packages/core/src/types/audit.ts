import { z } from "zod";
import type { ScanId } from "./scan.js";

/** Outcome of one audit-check finding, severity-ladder order: pass < info < warn < fail. */
export const SeveritySchema = z.enum(["pass", "info", "warn", "fail"]);
export type Severity = z.infer<typeof SeveritySchema>;

/**
 * One finding emitted by an audit check. `pageUrl` is undefined for
 * site-level findings (robots-ai, llms-txt). `evidence` carries the
 * structured backup data shown in the HTML report's "Evidence"
 * <details> block — keep it JSON-serializable.
 */
export const FindingSchema = z.object({
  checkId: z.string(),
  severity: SeveritySchema,
  pointsEarned: z.number().int().min(0),
  pointsPossible: z.number().int().positive(),
  message: z.string(),
  evidence: z.record(z.string(), z.unknown()).optional(),
  remediation: z.string().optional(),
  pageUrl: z.string().url().optional(),
});
export type AuditFinding = z.infer<typeof FindingSchema>;

/**
 * Aggregate result of running every audit check against one crawl.
 * `score` is clamped to [0, 100]; `byCheck` is keyed by `AuditCheck.id`.
 */
export interface AuditResult {
  readonly scanId: ScanId;
  readonly score: number;
  readonly pointsEarned: number;
  readonly pointsPossible: number;
  readonly findings: readonly AuditFinding[];
  readonly byCheck: Readonly<Record<string, readonly AuditFinding[]>>;
}
