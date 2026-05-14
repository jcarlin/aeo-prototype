import Airtable from "airtable";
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
import { StateStoreError } from "@aeo/core/errors";
import type { ScanUpdatePatch, StateStore } from "./types.js";

export interface AirtableStateStoreOptions {
  readonly apiKey: string;
  readonly baseId: string;
  readonly tableName?: string;
}

const ARTIFACT_FIELD: Readonly<Record<ArtifactKind, string>> = {
  "robots-txt": "artifact_robots_txt",
  jsonld: "artifact_jsonld",
  "llms-txt": "artifact_llms_txt",
  remediation: "artifact_remediation",
  "report-html": "report_url",
  "report-json": "report_json_url",
  "audit-json": "audit_json_path",
  manifest: "manifest_url",
};

export class AirtableStateStore implements StateStore {
  readonly name = "airtable";
  readonly isReal = true;

  private readonly table: Airtable.Table<Airtable.FieldSet>;

  constructor(opts: AirtableStateStoreOptions) {
    const base = new Airtable({ apiKey: opts.apiKey }).base(opts.baseId);
    this.table = base(opts.tableName ?? "Scans");
  }

  async createScan(input: ScanInput, id?: ScanId): Promise<ScanRef> {
    const scanId = id ?? (ulid() as ScanId);
    try {
      const records = await this.table.create([
        {
          fields: {
            scan_id: scanId,
            domain: input.domain,
            vertical: input.vertical,
            city: input.city,
            state: "queued",
          },
        },
      ]);
      const created = records[0];
      if (!created) throw new StateStoreError("Airtable create returned no records");
      return { id: scanId, airtableId: created.id };
    } catch (cause) {
      throw new StateStoreError("Failed to create Airtable scan", cause);
    }
  }

  async transition(ref: ScanRef, to: ScanState, meta?: Record<string, unknown>): Promise<void> {
    if (!ref.airtableId) throw new StateStoreError("Cannot transition scan without airtableId");
    const fields: Airtable.FieldSet = { state: to };
    if (meta && typeof meta["notes"] === "string") fields["notes"] = meta["notes"];
    if (to === "audited" && typeof meta?.["auditScore"] === "number") {
      fields["audit_score"] = meta["auditScore"];
    }
    try {
      await this.table.update(ref.airtableId, fields);
    } catch (cause) {
      throw new StateStoreError("Airtable transition failed", cause);
    }
  }

  async update(ref: ScanRef, patch: ScanUpdatePatch): Promise<void> {
    if (!ref.airtableId) throw new StateStoreError("Cannot update scan without airtableId");
    const fields: Airtable.FieldSet = {};
    if (patch.auditScore !== undefined) fields["audit_score"] = patch.auditScore;
    if (patch.cms !== undefined) fields["cms"] = patch.cms;
    if (patch.jsOnlyPct !== undefined) fields["js_only_pct"] = patch.jsOnlyPct;
    if (patch.pagesCrawled !== undefined) fields["pages_crawled"] = patch.pagesCrawled;
    if (patch.reportUrl !== undefined) fields["report_url"] = patch.reportUrl;
    if (patch.auditJsonPath !== undefined) fields["audit_json_path"] = patch.auditJsonPath;
    if (patch.notes !== undefined) fields["notes"] = patch.notes;
    if (Object.keys(fields).length === 0) return;
    try {
      await this.table.update(ref.airtableId, fields);
    } catch (cause) {
      throw new StateStoreError("Airtable update failed", cause);
    }
  }

  async attachArtifact(ref: ScanRef, kind: ArtifactKind, location: string): Promise<void> {
    if (!ref.airtableId) throw new StateStoreError("Cannot attach artifact without airtableId");
    const field = ARTIFACT_FIELD[kind];
    try {
      await this.table.update(ref.airtableId, { [field]: location });
    } catch (cause) {
      throw new StateStoreError("Airtable artifact attach failed", cause);
    }
  }

  // Findings live in SQLite for v1 (Airtable record limits). Per SCHEMAS.md.
  async recordFinding(_ref: ScanRef, _finding: AuditFinding): Promise<void> {
    return;
  }

  async findByState(state: ScanState): Promise<readonly ScanRef[]> {
    try {
      const records = await this.table
        .select({ filterByFormula: `{state} = "${state}"` })
        .all();
      return records.map((r) => ({
        id: (r.get("scan_id") as string) as ScanId,
        airtableId: r.id,
      }));
    } catch (cause) {
      throw new StateStoreError("Airtable findByState failed", cause);
    }
  }

  async get(scanId: ScanId): Promise<ScanRecord | null> {
    try {
      const records = await this.table
        .select({ filterByFormula: `{scan_id} = "${scanId}"`, maxRecords: 1 })
        .all();
      const row = records[0];
      if (!row) return null;
      const created = (row.get("created_at") as string) ?? new Date().toISOString();
      const updated = (row.get("updated_at") as string) ?? created;
      const airtableId = row.id;
      return {
        id: scanId,
        domain: (row.get("domain") as string) ?? "",
        vertical: (row.get("vertical") as ScanRecord["vertical"]) ?? "other",
        city: (row.get("city") as string) ?? "",
        state: (row.get("state") as ScanState) ?? "queued",
        auditScore: (row.get("audit_score") as number | null) ?? null,
        cms: (row.get("cms") as string | null) ?? null,
        jsOnlyPct: (row.get("js_only_pct") as number | null) ?? null,
        pagesCrawled: (row.get("pages_crawled") as number | null) ?? 0,
        createdAt: created,
        updatedAt: updated,
        airtableId,
      };
    } catch (cause) {
      throw new StateStoreError("Airtable get failed", cause);
    }
  }
}
