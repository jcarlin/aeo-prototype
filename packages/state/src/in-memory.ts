import { ulid } from "ulid";
import type {
  ArtifactKind,
  ScanId,
  ScanInput,
  ScanRecord,
  ScanRef,
  ScanState,
} from "@aeo/core/types/scan";
import type { AuditFinding } from "@aeo/core/types/audit";
import type { ScanUpdatePatch, StateStore } from "./types.js";

interface StoredScan {
  record: ScanRecord;
  artifacts: Array<{ kind: ArtifactKind; location: string }>;
  findings: AuditFinding[];
}

export class InMemoryStateStore implements StateStore {
  readonly name = "in-memory";
  readonly isReal = false;
  private readonly scans = new Map<ScanId, StoredScan>();

  async createScan(input: ScanInput, id?: ScanId): Promise<ScanRef> {
    const scanId = id ?? (ulid() as ScanId);
    const now = new Date().toISOString();
    const record: ScanRecord = {
      id: scanId,
      domain: input.domain,
      vertical: input.vertical,
      city: input.city,
      state: "queued",
      auditScore: null,
      cms: null,
      jsOnlyPct: null,
      pagesCrawled: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.scans.set(scanId, { record, artifacts: [], findings: [] });
    return { id: scanId };
  }

  async transition(ref: ScanRef, to: ScanState, _meta?: Record<string, unknown>): Promise<void> {
    const stored = this.requireScan(ref.id);
    stored.record = { ...stored.record, state: to, updatedAt: new Date().toISOString() };
  }

  async update(ref: ScanRef, patch: ScanUpdatePatch): Promise<void> {
    const stored = this.requireScan(ref.id);
    stored.record = {
      ...stored.record,
      ...(patch.auditScore !== undefined ? { auditScore: patch.auditScore } : {}),
      ...(patch.cms !== undefined ? { cms: patch.cms } : {}),
      ...(patch.jsOnlyPct !== undefined ? { jsOnlyPct: patch.jsOnlyPct } : {}),
      ...(patch.pagesCrawled !== undefined ? { pagesCrawled: patch.pagesCrawled } : {}),
      updatedAt: new Date().toISOString(),
    };
  }

  async attachArtifact(ref: ScanRef, kind: ArtifactKind, location: string): Promise<void> {
    this.requireScan(ref.id).artifacts.push({ kind, location });
  }

  async recordFinding(ref: ScanRef, finding: AuditFinding): Promise<void> {
    this.requireScan(ref.id).findings.push(finding);
  }

  async findByState(state: ScanState): Promise<readonly ScanRef[]> {
    return Array.from(this.scans.values())
      .filter((s) => s.record.state === state)
      .map((s) => ({ id: s.record.id }));
  }

  async get(scanId: ScanId): Promise<ScanRecord | null> {
    return this.scans.get(scanId)?.record ?? null;
  }

  /** Test helper. */
  getStored(scanId: ScanId): StoredScan | undefined {
    return this.scans.get(scanId);
  }

  private requireScan(id: ScanId): StoredScan {
    const stored = this.scans.get(id);
    if (!stored) throw new Error(`No scan with id=${id}`);
    return stored;
  }
}
