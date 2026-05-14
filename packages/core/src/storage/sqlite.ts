import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import Database from "better-sqlite3";
import type { Database as DatabaseType } from "better-sqlite3";
import type { AuditFinding } from "../types/audit.js";
import type { ArtifactKind, ScanId, ScanRecord, ScanState, Vertical } from "../types/scan.js";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS scans (
  id            TEXT PRIMARY KEY,
  domain        TEXT NOT NULL,
  vertical      TEXT NOT NULL,
  city          TEXT NOT NULL,
  state         TEXT NOT NULL,
  audit_score   INTEGER,
  cms           TEXT,
  js_only_pct   INTEGER,
  pages_crawled INTEGER DEFAULT 0,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  airtable_id   TEXT,
  github_issue  INTEGER
);
CREATE INDEX IF NOT EXISTS idx_scans_state ON scans(state);
CREATE INDEX IF NOT EXISTS idx_scans_domain ON scans(domain);

CREATE TABLE IF NOT EXISTS crawl_pages (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  scan_id              TEXT NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
  url                  TEXT NOT NULL,
  status_code          INTEGER,
  static_html_sha256   TEXT,
  rendered_html_sha256 TEXT,
  static_text_len      INTEGER,
  rendered_text_len    INTEGER,
  mode                 TEXT NOT NULL,
  js_only              INTEGER NOT NULL,
  render_ms            INTEGER,
  fetched_at           TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_crawl_scan ON crawl_pages(scan_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_crawl_unique ON crawl_pages(scan_id, url);

CREATE TABLE IF NOT EXISTS findings (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  scan_id         TEXT NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
  check_id        TEXT NOT NULL,
  severity        TEXT NOT NULL,
  points_earned   INTEGER NOT NULL,
  points_possible INTEGER NOT NULL,
  message         TEXT NOT NULL,
  evidence_json   TEXT,
  remediation     TEXT,
  page_url        TEXT,
  created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_findings_scan ON findings(scan_id);
CREATE INDEX IF NOT EXISTS idx_findings_check ON findings(check_id);

CREATE TABLE IF NOT EXISTS artifacts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  scan_id     TEXT NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  path        TEXT NOT NULL,
  sha256      TEXT NOT NULL,
  size_bytes  INTEGER NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_artifacts_scan ON artifacts(scan_id);

CREATE TABLE IF NOT EXISTS llm_calls (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  scan_id     TEXT REFERENCES scans(id) ON DELETE SET NULL,
  model       TEXT NOT NULL,
  purpose     TEXT NOT NULL,
  tokens_in   INTEGER NOT NULL,
  tokens_out  INTEGER NOT NULL,
  cost_usd    REAL NOT NULL,
  latency_ms  INTEGER NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_llm_scan ON llm_calls(scan_id);
`;

export interface LlmCallRecord {
  readonly scanId: ScanId | null;
  readonly model: string;
  readonly purpose: string;
  readonly tokensIn: number;
  readonly tokensOut: number;
  readonly costUsd: number;
  readonly latencyMs: number;
}

export interface CrawlPageRow {
  readonly scanId: ScanId;
  readonly url: string;
  readonly statusCode: number;
  readonly staticHtmlSha256: string | null;
  readonly renderedHtmlSha256: string | null;
  readonly staticTextLen: number;
  readonly renderedTextLen: number | null;
  readonly mode: string;
  readonly jsOnly: boolean;
  readonly renderMs: number | null;
  readonly fetchedAt: string;
}

export class SqliteStore {
  private readonly db: DatabaseType;

  constructor(dbPath?: string) {
    const resolved = dbPath ?? defaultDbPath();
    if (resolved !== ":memory:") {
      mkdirSync(dirname(resolved), { recursive: true });
    }
    this.db = new Database(resolved);
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    this.db.exec(SCHEMA);
  }

  insertScan(record: {
    id: ScanId;
    domain: string;
    vertical: Vertical;
    city: string;
    state: ScanState;
    createdAt: string;
    airtableId?: string;
    githubIssue?: number;
  }): void {
    this.db
      .prepare(
        `INSERT INTO scans (id, domain, vertical, city, state, created_at, updated_at, airtable_id, github_issue)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        record.id,
        record.domain,
        record.vertical,
        record.city,
        record.state,
        record.createdAt,
        record.createdAt,
        record.airtableId ?? null,
        record.githubIssue ?? null,
      );
  }

  updateScan(
    id: ScanId,
    patch: Partial<{
      state: ScanState;
      auditScore: number;
      cms: string;
      jsOnlyPct: number;
      pagesCrawled: number;
      airtableId: string;
      githubIssue: number;
    }>,
  ): void {
    const fields: string[] = [];
    const values: unknown[] = [];
    if (patch.state !== undefined) {
      fields.push("state = ?");
      values.push(patch.state);
    }
    if (patch.auditScore !== undefined) {
      fields.push("audit_score = ?");
      values.push(patch.auditScore);
    }
    if (patch.cms !== undefined) {
      fields.push("cms = ?");
      values.push(patch.cms);
    }
    if (patch.jsOnlyPct !== undefined) {
      fields.push("js_only_pct = ?");
      values.push(patch.jsOnlyPct);
    }
    if (patch.pagesCrawled !== undefined) {
      fields.push("pages_crawled = ?");
      values.push(patch.pagesCrawled);
    }
    if (patch.airtableId !== undefined) {
      fields.push("airtable_id = ?");
      values.push(patch.airtableId);
    }
    if (patch.githubIssue !== undefined) {
      fields.push("github_issue = ?");
      values.push(patch.githubIssue);
    }
    if (fields.length === 0) return;
    fields.push("updated_at = ?");
    values.push(new Date().toISOString());
    values.push(id);
    this.db.prepare(`UPDATE scans SET ${fields.join(", ")} WHERE id = ?`).run(...values);
  }

  getScan(id: ScanId): ScanRecord | null {
    const row = this.db
      .prepare(
        `SELECT id, domain, vertical, city, state, audit_score, cms, js_only_pct,
                pages_crawled, created_at, updated_at, airtable_id, github_issue
         FROM scans WHERE id = ?`,
      )
      .get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: row["id"] as ScanId,
      domain: row["domain"] as string,
      vertical: row["vertical"] as ScanRecord["vertical"],
      city: row["city"] as string,
      state: row["state"] as ScanState,
      auditScore: (row["audit_score"] as number | null) ?? null,
      cms: (row["cms"] as string | null) ?? null,
      jsOnlyPct: (row["js_only_pct"] as number | null) ?? null,
      pagesCrawled: (row["pages_crawled"] as number | null) ?? 0,
      createdAt: row["created_at"] as string,
      updatedAt: row["updated_at"] as string,
      ...(row["airtable_id"] ? { airtableId: row["airtable_id"] as string } : {}),
      ...(row["github_issue"] ? { githubIssue: row["github_issue"] as number } : {}),
    };
  }

  insertCrawlPage(row: CrawlPageRow): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO crawl_pages
         (scan_id, url, status_code, static_html_sha256, rendered_html_sha256,
          static_text_len, rendered_text_len, mode, js_only, render_ms, fetched_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        row.scanId,
        row.url,
        row.statusCode,
        row.staticHtmlSha256,
        row.renderedHtmlSha256,
        row.staticTextLen,
        row.renderedTextLen,
        row.mode,
        row.jsOnly ? 1 : 0,
        row.renderMs,
        row.fetchedAt,
      );
  }

  insertFinding(scanId: ScanId, finding: AuditFinding): void {
    this.db
      .prepare(
        `INSERT INTO findings
         (scan_id, check_id, severity, points_earned, points_possible,
          message, evidence_json, remediation, page_url, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        scanId,
        finding.checkId,
        finding.severity,
        finding.pointsEarned,
        finding.pointsPossible,
        finding.message,
        finding.evidence ? JSON.stringify(finding.evidence) : null,
        finding.remediation ?? null,
        finding.pageUrl ?? null,
        new Date().toISOString(),
      );
  }

  insertArtifact(record: {
    scanId: ScanId;
    kind: ArtifactKind;
    path: string;
    sha256: string;
    sizeBytes: number;
  }): void {
    this.db
      .prepare(
        `INSERT INTO artifacts (scan_id, kind, path, sha256, size_bytes, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        record.scanId,
        record.kind,
        record.path,
        record.sha256,
        record.sizeBytes,
        new Date().toISOString(),
      );
  }

  insertLlmCall(record: LlmCallRecord): void {
    this.db
      .prepare(
        `INSERT INTO llm_calls (scan_id, model, purpose, tokens_in, tokens_out,
          cost_usd, latency_ms, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        record.scanId,
        record.model,
        record.purpose,
        record.tokensIn,
        record.tokensOut,
        record.costUsd,
        record.latencyMs,
        new Date().toISOString(),
      );
  }

  totalCostUsd(scanId: ScanId): number {
    const row = this.db
      .prepare("SELECT COALESCE(SUM(cost_usd), 0) AS total FROM llm_calls WHERE scan_id = ?")
      .get(scanId) as { total: number };
    return row.total;
  }

  close(): void {
    this.db.close();
  }
}

export function defaultDbPath(): string {
  const stateDir = process.env["AEO_STATE_DIR"];
  if (stateDir) {
    const expanded = stateDir.startsWith("~") ? stateDir.replace("~", homedir()) : stateDir;
    return resolve(expanded, "state.db");
  }
  return resolve(homedir(), ".aeo-pipeline", "state.db");
}
