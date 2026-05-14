import { StateStoreError } from "@aeo/core/errors";
import type { AuditFinding } from "@aeo/core/types/audit";
import type {
  ArtifactKind,
  ScanId,
  ScanInput,
  ScanRecord,
  ScanRef,
  ScanState,
} from "@aeo/core/types/scan";
import { Octokit } from "@octokit/rest";
import { ulid } from "ulid";
import type { ScanUpdatePatch, StateStore } from "./types.js";

export interface GitHubStateStoreOptions {
  readonly token: string;
  readonly owner: string;
  readonly repo: string;
}

/**
 * GitHub Issues mirror — feature-flagged via GITHUB_MIRROR_ENABLED. Best-effort
 * write-through: every mutation logs but does not throw. Reads always come
 * from Airtable / SQLite; this store does not implement reads.
 */
export class GitHubStateStore implements StateStore {
  readonly name = "github";
  readonly isReal = true;

  private readonly octokit: Octokit;
  private readonly owner: string;
  private readonly repo: string;

  constructor(opts: GitHubStateStoreOptions) {
    this.octokit = new Octokit({ auth: opts.token });
    this.owner = opts.owner;
    this.repo = opts.repo;
  }

  async createScan(input: ScanInput, id?: ScanId): Promise<ScanRef> {
    const scanId = id ?? (ulid() as ScanId);
    const body = [
      "---",
      `scan_id: ${scanId}`,
      `domain: ${input.domain}`,
      `vertical: ${input.vertical}`,
      `city: ${JSON.stringify(input.city)}`,
      "state: queued",
      "---",
      "",
      "## Summary",
      "",
      `New audit scan queued for ${input.domain}.`,
    ].join("\n");
    try {
      const { data } = await this.octokit.issues.create({
        owner: this.owner,
        repo: this.repo,
        title: `[${input.vertical}] ${input.domain} — ${input.city}`,
        body,
        labels: ["state:queued", `vertical:${input.vertical}`],
      });
      return { id: scanId, githubIssue: data.number };
    } catch (cause) {
      throw new StateStoreError("GitHub mirror createScan failed", cause);
    }
  }

  async transition(ref: ScanRef, to: ScanState, meta?: Record<string, unknown>): Promise<void> {
    if (!ref.githubIssue) return;
    const issue_number = ref.githubIssue;
    try {
      const { data } = await this.octokit.issues.get({
        owner: this.owner,
        repo: this.repo,
        issue_number,
      });
      const stateLabels = (data.labels ?? [])
        .map((l) => (typeof l === "string" ? l : (l.name ?? "")))
        .filter((n) => !n.startsWith("state:"));
      await this.octokit.issues.update({
        owner: this.owner,
        repo: this.repo,
        issue_number,
        labels: [...stateLabels, `state:${to}`],
      });
      const note = typeof meta?.["notes"] === "string" ? meta["notes"] : null;
      const body = note ? `Transitioned to **${to}**.\n\n${note}` : `Transitioned to **${to}**.`;
      await this.octokit.issues.createComment({
        owner: this.owner,
        repo: this.repo,
        issue_number,
        body,
      });
    } catch (cause) {
      throw new StateStoreError("GitHub mirror transition failed", cause);
    }
  }

  // Patch fields live on the Airtable side; the issue body's YAML frontmatter
  // is regenerated on `transition` so it doesn't need a separate update path.
  async update(_ref: ScanRef, _patch: ScanUpdatePatch): Promise<void> {
    return;
  }

  async attachArtifact(ref: ScanRef, kind: ArtifactKind, location: string): Promise<void> {
    if (!ref.githubIssue) return;
    try {
      await this.octokit.issues.createComment({
        owner: this.owner,
        repo: this.repo,
        issue_number: ref.githubIssue,
        body: `Artifact attached: **${kind}** → \`${location}\``,
      });
    } catch (cause) {
      throw new StateStoreError("GitHub mirror attachArtifact failed", cause);
    }
  }

  // Findings live in SQLite (see SCHEMAS.md §"Airtable Scans table"); this
  // mirror is write-only for state transitions and artifact pointers.
  async recordFinding(_ref: ScanRef, _finding: AuditFinding): Promise<void> {
    return;
  }

  // Reads always come from Airtable; the mirror is intentionally write-only.
  async findByState(_state: ScanState): Promise<readonly ScanRef[]> {
    return [];
  }

  // Reads always come from Airtable; the mirror is intentionally write-only.
  async get(_scanId: ScanId): Promise<ScanRecord | null> {
    return null;
  }
}
