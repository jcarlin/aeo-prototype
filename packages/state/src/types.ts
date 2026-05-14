import type { AuditFinding } from "@aeo/core/types/audit";
import type {
  ArtifactKind,
  ScanId,
  ScanInput,
  ScanRecord,
  ScanRef,
  ScanState,
} from "@aeo/core/types/scan";

/**
 * Workflow-state contract. Every store (Airtable, InMemory, GitHub mirror,
 * Multiplex) implements this interface. Reads come from the authoritative
 * store; the multiplex wrapper fires mirror-side writes best-effort.
 *
 * Per ARCHITECTURE.md ADR-003, Airtable is authoritative and SQLite holds
 * the per-scan technical record; this interface deliberately doesn't
 * expose SQLite-only data.
 */
export interface StateStore {
  readonly name: string;
  readonly isReal: boolean;
  createScan(input: ScanInput, id?: ScanId): Promise<ScanRef>;
  transition(ref: ScanRef, to: ScanState, meta?: Record<string, unknown>): Promise<void>;
  update(ref: ScanRef, patch: ScanUpdatePatch): Promise<void>;
  attachArtifact(ref: ScanRef, kind: ArtifactKind, location: string): Promise<void>;
  recordFinding(ref: ScanRef, finding: AuditFinding): Promise<void>;
  findByState(state: ScanState): Promise<readonly ScanRef[]>;
  get(scanId: ScanId): Promise<ScanRecord | null>;
}

/**
 * Sparse patch applied via `StateStore.update`. Every field is optional;
 * `undefined` means "leave this column alone". Mirrors the writable
 * subset of the Airtable Scans table.
 */
export interface ScanUpdatePatch {
  readonly auditScore?: number;
  readonly cms?: string;
  readonly jsOnlyPct?: number;
  readonly pagesCrawled?: number;
  readonly reportUrl?: string;
  readonly auditJsonPath?: string;
  readonly notes?: string;
}
