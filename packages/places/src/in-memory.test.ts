import { describe, expect, it } from "vitest";
import { InMemoryPlacesClient } from "./in-memory.js";

describe("InMemoryPlacesClient", () => {
  it("matches by city case-insensitively", async () => {
    const c = new InMemoryPlacesClient();
    const r = await c.search({ city: "austin, tx", vertical: "plumber" });
    expect(r.length).toBeGreaterThan(0);
    expect(r.every((p) => p.city.toLowerCase() === "austin, tx")).toBe(true);
  });

  it("respects the limit", async () => {
    const c = new InMemoryPlacesClient();
    const r = await c.search({ city: "Austin, TX", vertical: "plumber", limit: 1 });
    expect(r).toHaveLength(1);
  });

  it("returns no results for an unknown city", async () => {
    const c = new InMemoryPlacesClient();
    const r = await c.search({ city: "Atlantis", vertical: "plumber" });
    expect(r).toHaveLength(0);
  });
});
