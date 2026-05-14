import { V1_GENERATORS } from "@aeo/core/generate";
import { generateAssets } from "@aeo/core/generate/runner";
import type { GenerateRunResult } from "@aeo/core/generate/runner";
import type { GenerateInput } from "@aeo/core/generate/types";
import { enforceBudget } from "@aeo/core/llm/budget";
import { logger } from "@aeo/core/observability/logger";

export interface GeneratorOrchestratorOptions {
  readonly input: GenerateInput;
  readonly outputDir: string;
  readonly budgetUsd?: number;
}

/**
 * v1 orchestrator: runs the deterministic + LLM-prose generators in registry
 * order. Budget is enforced between generators by polling cumulative LLM cost
 * from the ModelProvider. Phase 2 replaces this with a full Claude Agent SDK
 * loop using the tool wrappers defined in agents/generator-orchestrator.md.
 */
export async function runGeneratorOrchestrator(
  opts: GeneratorOrchestratorOptions,
): Promise<GenerateRunResult> {
  const log = logger.child({ scanId: opts.input.crawl.scanId, subagent: "generate" });
  log.info(
    { generators: V1_GENERATORS.length, provider: opts.input.modelProvider.name },
    "generate: orchestrator start",
  );

  await enforceBudget(opts.input.modelProvider, opts.input.crawl.scanId, opts.budgetUsd);
  const result = await generateAssets(V1_GENERATORS, opts.input, opts.outputDir);
  await enforceBudget(opts.input.modelProvider, opts.input.crawl.scanId, opts.budgetUsd);

  log.info({ artifacts: result.artifacts.length }, "generate: orchestrator complete");
  return result;
}
