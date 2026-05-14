import { z } from "zod";

export const SeveritySchema = z.enum(["pass", "info", "warn", "fail"]);
export type Severity = z.infer<typeof SeveritySchema>;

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

export interface AuditResult {
  readonly scanId: string;
  readonly score: number;
  readonly pointsEarned: number;
  readonly pointsPossible: number;
  readonly findings: readonly AuditFinding[];
  readonly byCheck: Readonly<Record<string, readonly AuditFinding[]>>;
}
