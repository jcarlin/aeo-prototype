import { jsonldGenerator } from "./jsonld.js";
import { llmsTxtGenerator } from "./llms-txt.js";
import { remediationGenerator } from "./remediation.js";
import { robotsTxtGenerator } from "./robots-txt.js";
import type { AssetGenerator } from "./types.js";

export const V1_GENERATORS: readonly AssetGenerator[] = [
  robotsTxtGenerator,
  jsonldGenerator,
  llmsTxtGenerator,
  remediationGenerator,
];
