import { z } from "zod";

/**
 * Stages of the scan state machine. Transitions are linear in the happy path:
 * queued → crawling → audited → assets-generated → delivered → monitoring.
 * `error` is a terminal state set on any unrecoverable failure.
 */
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

/** SMB vertical that drives JSON-LD template selection and remediation copy. */
export const VerticalSchema = z.enum([
  "plumber",
  "dentist",
  "lawyer",
  "contractor",
  "restaurant",
  "other",
]);
export type Vertical = z.infer<typeof VerticalSchema>;

/** Required arguments to start a scan. `domain` is bare host (no protocol, no path). */
export const ScanInputSchema = z.object({
  domain: z.string().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/),
  vertical: VerticalSchema,
  city: z.string().min(1),
});
export type ScanInput = z.infer<typeof ScanInputSchema>;

/**
 * ULID identifying one scan run. Branded so callers can't mix it up with
 * other opaque string IDs (e.g. Airtable record IDs).
 */
export type ScanId = string & { readonly __brand: "ScanId" };

/**
 * robots.txt policy template selected by the CLI flag `--policy`. Drives
 * which `templates/robots-txt/*.hbs` file the generator picks.
 */
export const PolicySchema = z.enum([
  "allow-citations",
  "allow-citations-block-training",
  "block-all",
]);
export type Policy = z.infer<typeof PolicySchema>;

/**
 * Pointer to a scan across all state stores. `id` is canonical; the two
 * optional fields hold per-store handles populated by `StateStore.createScan`.
 */
export interface ScanRef {
  readonly id: ScanId;
  readonly airtableId?: string;
  readonly githubIssue?: number;
}

/**
 * Full materialized scan row as returned by `StateStore.get()`. Nullable
 * fields are populated as the pipeline progresses (auditScore after
 * `audited`, jsOnlyPct after `crawling`, etc.).
 */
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

/**
 * Discriminator for the artifacts written under
 * `out/<domain>/<scanId>/`. Matches the keys of `ARTIFACT_FIELD` in
 * @aeo/state/airtable.
 */
export type ArtifactKind =
  | "robots-txt"
  | "jsonld"
  | "llms-txt"
  | "remediation"
  | "report-html"
  | "report-json"
  | "audit-json"
  | "manifest";

/** Persisted record of one generated artifact, mirrored in SQLite + Airtable. */
export interface ArtifactRecord {
  readonly scanId: ScanId;
  readonly kind: ArtifactKind;
  readonly path: string;
  readonly sha256: string;
  readonly sizeBytes: number;
  readonly createdAt: string;
}
