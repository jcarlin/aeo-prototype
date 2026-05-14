import { StateStoreError } from "@aeo/core/errors";
import type { AuditFinding } from "@aeo/core/types/audit";
import {
  type ArtifactKind,
  type ScanId,
  type ScanInput,
  type ScanRecord,
  type ScanRef,
  ScanStateSchema,
  VerticalSchema,
} from "@aeo/core/types/scan";
import type { ScanState } from "@aeo/core/types/scan";
import Airtable from "airtable";
import { ulid } from "ulid";
import { z } from "zod";
import type { ScanUpdatePatch, StateStore } from "./types.js";

/**
 * Shape of one Airtable Scans row after passing through `record.fields()`.
 * Field names mirror the columns documented in SCHEMAS.md §"Airtable Scans
 * table". All cells are optional because Airtable strips empty fields from
 * the response.
 */
const ScansAirtableRowSchema = z.object({
  scan_id: z.string().optional(),
  domain: z.string().optional(),
  vertical: VerticalSchema.optional(),
  city: z.string().optional(),
  state: ScanStateSchema.optional(),
  audit_score: z.number().nullable().optional(),
  cms: z.string().nullable().optional(),
  js_only_pct: z.number().nullable().optional(),
  pages_crawled: z.number().nullable().optional(),
  created_at: z.string().optional(),
  updated_at: z.string().optional(),
});
type ScansAirtableRow = z.infer<typeof ScansAirtableRowSchema>;

function parseRow(record: Airtable.Record<Airtable.FieldSet>): ScansAirtableRow {
  return ScansAirtableRowSchema.parse(record.fields);
}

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
      const records = await this.table.select({ filterByFormula: `{state} = "${state}"` }).all();
      return records.map((r) => {
        const row = parseRow(r);
        return {
          id: (row.scan_id ?? "") as ScanId,
          airtableId: r.id,
        };
      });
    } catch (cause) {
      throw new StateStoreError("Airtable findByState failed", cause);
    }
  }

  async get(scanId: ScanId): Promise<ScanRecord | null> {
    try {
      const records = await this.table
        .select({ filterByFormula: `{scan_id} = "${scanId}"`, maxRecords: 1 })
        .all();
      const record = records[0];
      if (!record) return null;
      const row = parseRow(record);
      const created = row.created_at ?? new Date().toISOString();
      return {
        id: scanId,
        domain: row.domain ?? "",
        vertical: row.vertical ?? "other",
        city: row.city ?? "",
        state: row.state ?? "queued",
        auditScore: row.audit_score ?? null,
        cms: row.cms ?? null,
        jsOnlyPct: row.js_only_pct ?? null,
        pagesCrawled: row.pages_crawled ?? 0,
        createdAt: created,
        updatedAt: row.updated_at ?? created,
        airtableId: record.id,
      };
    } catch (cause) {
      throw new StateStoreError("Airtable get failed", cause);
    }
  }
}
