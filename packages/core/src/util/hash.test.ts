import { describe, expect, it } from "vitest";
import { sha256 } from "./hash.js";

describe("sha256", () => {
  it("hashes empty string to the known SHA-256 of empty", () => {
    expect(sha256("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  });

  it("is deterministic across calls", () => {
    expect(sha256("hello world")).toBe(sha256("hello world"));
  });
});
