import type { ScanId } from "@aeo/core/types/scan";
import { describe, expect, it, vi } from "vitest";
import { InMemoryStateStore } from "./in-memory.js";
import { MultiplexStateStore } from "./multiplex.js";
import type { StateStore } from "./types.js";

function makeFailingMirror(): StateStore {
  return {
    name: "failing-mirror",
    isReal: false,
    async createScan() {
      throw new Error("mirror boom");
    },
    async transition() {
      throw new Error("mirror boom");
    },
    async update() {
      throw new Error("mirror boom");
    },
    async attachArtifact() {
      throw new Error("mirror boom");
    },
    async recordFinding() {},
    async findByState() {
      return [];
    },
    async get() {
      return null;
    },
  };
}

describe("MultiplexStateStore", () => {
  it("returns the primary ref even when mirror.createScan throws", async () => {
    const primary = new InMemoryStateStore();
    const mux = new MultiplexStateStore(primary, makeFailingMirror());
    const ref = await mux.createScan({ domain: "x.example", vertical: "plumber", city: "Austin" });
    expect(ref.id).toBeTruthy();
  });

  it("forwards transition/update/attach to primary even when mirror throws", async () => {
    const primary = new InMemoryStateStore();
    const mux = new MultiplexStateStore(primary, makeFailingMirror());
    const ref = await mux.createScan({ domain: "y.example", vertical: "plumber", city: "Austin" });
    await mux.transition(ref, "audited");
    expect((await primary.get(ref.id as ScanId))?.state).toBe("audited");
  });

  it("reads always come from primary", async () => {
    const primary = new InMemoryStateStore();
    const mirror = makeFailingMirror();
    const mirrorGet = vi.spyOn(mirror, "get");
    const mux = new MultiplexStateStore(primary, mirror);
    const ref = await mux.createScan({ domain: "z.example", vertical: "plumber", city: "Austin" });
    await mux.get(ref.id as ScanId);
    expect(mirrorGet).not.toHaveBeenCalled();
  });
});
