import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { GenerationError } from "../errors.js";
import { logger } from "../observability/logger.js";
import { sha256 } from "../util/hash.js";
import type { ArtifactRecord, ScanId } from "../types/scan.js";
import type { AssetGenerator, GenerateInput } from "./types.js";

export interface GenerateRunResult {
  readonly artifacts: readonly ArtifactRecord[];
  readonly outputDir: string;
}

export async function generateAssets(
  generators: readonly AssetGenerator[],
  input: GenerateInput,
  outputDir: string,
): Promise<GenerateRunResult> {
  const log = logger.child({ scanId: input.crawl.scanId });
  const artifactsDir = join(outputDir, "artifacts");
  mkdirSync(artifactsDir, { recursive: true });

  const artifacts: ArtifactRecord[] = [];
  for (const generator of generators) {
    try {
      log.info({ generator: generator.id }, "generate: running");
      const asset = await generator.generate(input);
      const dest = join(outputDir, generator.outputPath);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, asset.content, "utf-8");
      const hash = sha256(asset.content);
      artifacts.push({
        scanId: input.crawl.scanId as ScanId,
        kind: generator.kind,
        path: generator.outputPath,
        sha256: hash,
        sizeBytes: Buffer.byteLength(asset.content, "utf-8"),
        createdAt: new Date().toISOString(),
      });
    } catch (cause) {
      log.error({ generator: generator.id, err: cause }, "generate: failed");
      throw new GenerationError(`Generator '${generator.id}' failed`, generator.id, cause);
    }
  }

  return { artifacts, outputDir };
}
