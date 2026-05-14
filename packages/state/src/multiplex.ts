import { logger } from "@aeo/core/observability/logger";
import type { AuditFinding } from "@aeo/core/types/audit";
import type {
  ArtifactKind,
  ScanId,
  ScanInput,
  ScanRecord,
  ScanRef,
  ScanState,
} from "@aeo/core/types/scan";
import type { ScanUpdatePatch, StateStore } from "./types.js";

/**
 * Writes to `primary` authoritatively; fires `mirror` best-effort (errors
 * logged, never thrown). Reads always come from `primary`.
 */
export class MultiplexStateStore implements StateStore {
  readonly name: string;
  readonly isReal: boolean;

  constructor(
    private readonly primary: StateStore,
    private readonly mirror: StateStore,
  ) {
    this.name = `${primary.name}+${mirror.name}`;
    this.isReal = primary.isReal;
  }

  async createScan(input: ScanInput, id?: ScanId): Promise<ScanRef> {
    const primaryRef = await this.primary.createScan(input, id);
    try {
      const mirrorRef = await this.mirror.createScan(input, primaryRef.id);
      return {
        ...primaryRef,
        ...(mirrorRef.githubIssue ? { githubIssue: mirrorRef.githubIssue } : {}),
      };
    } catch (err) {
      logger.warn({ err }, "Mirror createScan failed (continuing)");
      return primaryRef;
    }
  }

  async transition(ref: ScanRef, to: ScanState, meta?: Record<string, unknown>): Promise<void> {
    await this.primary.transition(ref, to, meta);
    try {
      await this.mirror.transition(ref, to, meta);
    } catch (err) {
      logger.warn({ err, to }, "Mirror transition failed (continuing)");
    }
  }

  async update(ref: ScanRef, patch: ScanUpdatePatch): Promise<void> {
    await this.primary.update(ref, patch);
    try {
      await this.mirror.update(ref, patch);
    } catch (err) {
      logger.warn({ err }, "Mirror update failed (continuing)");
    }
  }

  async attachArtifact(ref: ScanRef, kind: ArtifactKind, location: string): Promise<void> {
    await this.primary.attachArtifact(ref, kind, location);
    try {
      await this.mirror.attachArtifact(ref, kind, location);
    } catch (err) {
      logger.warn({ err, kind }, "Mirror attachArtifact failed (continuing)");
    }
  }

  async recordFinding(ref: ScanRef, finding: AuditFinding): Promise<void> {
    await this.primary.recordFinding(ref, finding);
  }

  async findByState(state: ScanState): Promise<readonly ScanRef[]> {
    return this.primary.findByState(state);
  }

  async get(scanId: ScanId): Promise<ScanRecord | null> {
    return this.primary.get(scanId);
  }
}
