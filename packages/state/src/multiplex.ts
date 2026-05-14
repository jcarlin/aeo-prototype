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
 * Run a mirror-side write best-effort: log on failure, never throw. Returns
 * the mirror's return value on success, or `undefined` on failure.
 */
async function runMirror<T>(
  label: string,
  fn: () => Promise<T>,
  context: Record<string, unknown> = {},
): Promise<T | undefined> {
  try {
    return await fn();
  } catch (err) {
    logger.warn({ ...context, err }, `Mirror ${label} failed (continuing)`);
    return undefined;
  }
}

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
    const mirrorRef = await runMirror("createScan", () =>
      this.mirror.createScan(input, primaryRef.id),
    );
    if (mirrorRef?.githubIssue !== undefined) {
      return { ...primaryRef, githubIssue: mirrorRef.githubIssue };
    }
    return primaryRef;
  }

  async transition(ref: ScanRef, to: ScanState, meta?: Record<string, unknown>): Promise<void> {
    await this.primary.transition(ref, to, meta);
    await runMirror("transition", () => this.mirror.transition(ref, to, meta), { to });
  }

  async update(ref: ScanRef, patch: ScanUpdatePatch): Promise<void> {
    await this.primary.update(ref, patch);
    await runMirror("update", () => this.mirror.update(ref, patch));
  }

  async attachArtifact(ref: ScanRef, kind: ArtifactKind, location: string): Promise<void> {
    await this.primary.attachArtifact(ref, kind, location);
    await runMirror("attachArtifact", () => this.mirror.attachArtifact(ref, kind, location), {
      kind,
    });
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
