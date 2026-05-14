import type { ModelProvider } from "../llm/types.js";
import type { AuditResult } from "../types/audit.js";
import type { CrawlResult } from "../types/crawl.js";
import type { ArtifactKind, Policy, Vertical } from "../types/scan.js";

/**
 * Everything an `AssetGenerator` needs to produce its artifact. Generators
 * read the crawl + audit, plus the per-scan flags (`vertical`, `city`,
 * `policy`) that influence template selection.
 */
export interface GenerateInput {
  readonly crawl: CrawlResult;
  readonly audit: AuditResult;
  readonly vertical: Vertical;
  readonly city: string;
  readonly policy: Policy;
  readonly modelProvider: ModelProvider;
}

/**
 * Generator output prior to disk write. `content` is the raw bytes that
 * `generateAssets()` writes; `metadata` is opaque per-generator info kept
 * for the report.
 */
export interface GeneratedAsset {
  readonly content: string;
  readonly contentType: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

/**
 * A single asset generator. The registry in `generate/index.ts` lists every
 * generator that should run for a v1 scan. Each generator is pure with
 * respect to its `GenerateInput` so it can be unit-tested without I/O.
 */
export interface AssetGenerator {
  readonly id: string;
  readonly kind: ArtifactKind;
  readonly outputPath: string;
  readonly generate: (input: GenerateInput) => Promise<GeneratedAsset>;
}
