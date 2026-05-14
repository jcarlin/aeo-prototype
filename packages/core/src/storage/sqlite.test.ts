import { describe, expect, it } from "vitest";
import type { ScanId } from "../types/scan.js";
import { SqliteStore } from "./sqlite.js";

describe("SqliteStore", () => {
  it("round-trips a scan record with findings and artifacts", () => {
    const db = new SqliteStore(":memory:");
    const id = "01ABCDEF" as ScanId;
    db.insertScan({
      id,
      domain: "example.com",
      vertical: "plumber",
      city: "Austin, TX",
      state: "queued",
      createdAt: new Date().toISOString(),
    });
    db.insertFinding(id, {
      checkId: "robots-ai",
      severity: "fail",
      pointsEarned: 3,
      pointsPossible: 10,
      message: "blocked",
    });
    db.insertArtifact({
      scanId: id,
      kind: "robots-txt",
      path: "artifacts/robots.txt",
      sha256: "abc123",
      sizeBytes: 1024,
    });
    db.insertLlmCall({
      scanId: id,
      model: "claude-sonnet-4-5",
      purpose: "jsonld",
      tokensIn: 100,
      tokensOut: 50,
      costUsd: 0.001,
      latencyMs: 250,
    });

    const record = db.getScan(id);
    expect(record).not.toBeNull();
    expect(record?.domain).toBe("example.com");
    expect(record?.vertical).toBe("plumber");
    expect(record?.state).toBe("queued");

    db.updateScan(id, { state: "audited", auditScore: 42 });
    expect(db.getScan(id)?.state).toBe("audited");
    expect(db.getScan(id)?.auditScore).toBe(42);

    expect(db.totalCostUsd(id)).toBeCloseTo(0.001);

    db.close();
  });
});
