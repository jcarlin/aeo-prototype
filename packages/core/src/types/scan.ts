import { z } from "zod";

export const ScanStateSchema = z.enum([
  "queued",
  "crawling",
  "audited",
  "assets-generated",
  "delivered",
  "monitoring",
  "error",
]);
export type ScanState = z.infer<typeof ScanStateSchema>;

export const VerticalSchema = z.enum([
  "plumber",
  "dentist",
  "lawyer",
  "contractor",
  "restaurant",
  "other",
]);
export type Vertical = z.infer<typeof VerticalSchema>;

export const ScanInputSchema = z.object({
  domain: z.string().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/),
  vertical: VerticalSchema,
  city: z.string().min(1),
});
export type ScanInput = z.infer<typeof ScanInputSchema>;

export type ScanId = string & { readonly __brand: "ScanId" };

export const PolicySchema = z.enum([
  "allow-citations",
  "allow-citations-block-training",
  "block-all",
]);
export type Policy = z.infer<typeof PolicySchema>;

export interface ScanRef {
  readonly id: ScanId;
  readonly airtableId?: string;
  readonly githubIssue?: number;
}

export interface ScanRecord {
  readonly id: ScanId;
  readonly domain: string;
  readonly vertical: Vertical;
  readonly city: string;
  readonly state: ScanState;
  readonly auditScore: number | null;
  readonly cms: string | null;
  readonly jsOnlyPct: number | null;
  readonly pagesCrawled: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly airtableId?: string;
  readonly githubIssue?: number;
}

export type ArtifactKind =
  | "robots-txt"
  | "jsonld"
  | "llms-txt"
  | "remediation"
  | "report-html"
  | "report-json"
  | "audit-json"
  | "manifest";

export interface ArtifactRecord {
  readonly scanId: ScanId;
  readonly kind: ArtifactKind;
  readonly path: string;
  readonly sha256: string;
  readonly sizeBytes: number;
  readonly createdAt: string;
}
