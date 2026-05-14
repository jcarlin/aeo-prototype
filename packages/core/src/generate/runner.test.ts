import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GenerationError } from "../errors.js";
import { makeGenerateInput } from "./__fixtures__/make-input.js";
import { generateAssets } from "./runner.js";
import type { AssetGenerator } from "./types.js";

const writingGenerator: AssetGenerator = {
  id: "test-asset",
  kind: "robots-txt",
  outputPath: "artifacts/robots.txt",
  async generate() {
    return { content: "User-agent: *\nAllow: /\n", contentType: "text/plain" };
  },
};

const throwingGenerator: AssetGenerator = {
  id: "broken",
  kind: "robots-txt",
  outputPath: "artifacts/broken.txt",
  async generate() {
    throw new Error("nope");
  },
};

describe("generateAssets", () => {
  let tmp: string;
  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "aeo-runner-test-"));
  });
  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it("writes the asset to disk and returns its artifact record", async () => {
    const result = await generateAssets([writingGenerator], makeGenerateInput(), tmp);
    expect(result.artifacts).toHaveLength(1);
    const artifact = result.artifacts[0];
    if (!artifact) throw new Error("expected at least one artifact");
    expect(artifact.kind).toBe("robots-txt");
    expect(artifact.sha256).toMatch(/^[a-f0-9]{64}$/);
    const onDisk = readFileSync(join(tmp, artifact.path), "utf-8");
    expect(onDisk).toBe("User-agent: *\nAllow: /\n");
  });

  it("wraps a thrown generator in GenerationError", async () => {
    await expect(
      generateAssets([throwingGenerator], makeGenerateInput(), tmp),
    ).rejects.toBeInstanceOf(GenerationError);
  });
});
