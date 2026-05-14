import type { AuditFinding } from "@aeo/core/types/audit";
import type {
  ArtifactKind,
  ScanId,
  ScanInput,
  ScanRecord,
  ScanRef,
  ScanState,
} from "@aeo/core/types/scan";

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

export interface ScanUpdatePatch {
  readonly auditScore?: number;
  readonly cms?: string;
  readonly jsOnlyPct?: number;
  readonly pagesCrawled?: number;
  readonly reportUrl?: string;
  readonly auditJsonPath?: string;
  readonly notes?: string;
}
