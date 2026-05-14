import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AnthropicModelProvider } from "./anthropic-provider.js";
import { createModelProvider } from "./factory.js";
import { InMemoryModelProvider } from "./in-memory-provider.js";

describe("createModelProvider", () => {
  const originalKey = process.env["ANTHROPIC_API_KEY"];
  // Node treats `process.env.X = undefined` as the literal string "undefined";
  // the `delete` operator is the only way to genuinely unset a var.
  beforeEach(() => {
    // biome-ignore lint/performance/noDelete: required to actually clear the env var
    delete process.env["ANTHROPIC_API_KEY"];
  });
  afterEach(() => {
    if (originalKey === undefined) {
      // biome-ignore lint/performance/noDelete: required to actually clear the env var
      delete process.env["ANTHROPIC_API_KEY"];
    } else {
      process.env["ANTHROPIC_API_KEY"] = originalKey;
    }
  });

  it("returns InMemoryModelProvider in dry-run mode regardless of API key", () => {
    process.env["ANTHROPIC_API_KEY"] = "sk-ant-test";
    const provider = createModelProvider({ dryRun: true });
    expect(provider).toBeInstanceOf(InMemoryModelProvider);
    expect(provider.isReal).toBe(false);
  });

  it("returns InMemoryModelProvider when no API key is set", () => {
    const provider = createModelProvider({});
    expect(provider).toBeInstanceOf(InMemoryModelProvider);
  });

  it("returns AnthropicModelProvider when a key is present and not dry-run", () => {
    process.env["ANTHROPIC_API_KEY"] = "sk-ant-test";
    const provider = createModelProvider({});
    expect(provider).toBeInstanceOf(AnthropicModelProvider);
    expect(provider.isReal).toBe(true);
  });
});
