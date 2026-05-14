import type { ScanId } from "@aeo/core/types/scan";
import { describe, expect, it } from "vitest";
import { InMemoryStateStore } from "./in-memory.js";

describe("InMemoryStateStore", () => {
  it("creates, transitions, attaches, and reads a scan", async () => {
    const store = new InMemoryStateStore();
    const ref = await store.createScan({
      domain: "acme.example.com",
      vertical: "plumber",
      city: "Austin, TX",
    });
    expect(ref.id).toBeTruthy();

    let record = await store.get(ref.id as ScanId);
    expect(record?.state).toBe("queued");

    await store.transition(ref, "crawling");
    record = await store.get(ref.id as ScanId);
    expect(record?.state).toBe("crawling");

    await store.update(ref, { auditScore: 42, cms: "wix" });
    record = await store.get(ref.id as ScanId);
    expect(record?.auditScore).toBe(42);
    expect(record?.cms).toBe("wix");

    await store.attachArtifact(ref, "robots-txt", "out/x/robots.txt");
    await store.recordFinding(ref, {
      checkId: "robots-ai",
      severity: "fail",
      pointsEarned: 3,
      pointsPossible: 10,
      message: "blocked",
    });
    const stored = store.getStored(ref.id as ScanId);
    expect(stored?.artifacts.length).toBe(1);
    expect(stored?.findings.length).toBe(1);
  });

  it("findByState filters correctly", async () => {
    const store = new InMemoryStateStore();
    const a = await store.createScan({
      domain: "a.example",
      vertical: "plumber",
      city: "Austin, TX",
    });
    const b = await store.createScan({
      domain: "b.example",
      vertical: "plumber",
      city: "Austin, TX",
    });
    await store.transition(b, "audited");
    expect((await store.findByState("queued")).map((r) => r.id)).toEqual([a.id]);
    expect((await store.findByState("audited")).map((r) => r.id)).toEqual([b.id]);
  });
});
