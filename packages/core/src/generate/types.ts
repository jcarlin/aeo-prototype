import type { ModelProvider } from "../llm/types.js";
import type { AuditResult } from "../types/audit.js";
import type { CrawlResult } from "../types/crawl.js";
import type { ArtifactKind, Policy, Vertical } from "../types/scan.js";

export interface GenerateInput {
  readonly crawl: CrawlResult;
  readonly audit: AuditResult;
  readonly vertical: Vertical;
  readonly city: string;
  readonly policy: Policy;
  readonly modelProvider: ModelProvider;
}

export interface GeneratedAsset {
  readonly content: string;
  readonly contentType: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface AssetGenerator {
  readonly id: string;
  readonly kind: ArtifactKind;
  readonly outputPath: string;
  readonly generate: (input: GenerateInput) => Promise<GeneratedAsset>;
}
