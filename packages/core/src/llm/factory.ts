import { logger } from "../observability/logger.js";
import type { SqliteStore } from "../storage/sqlite.js";
import { AnthropicModelProvider } from "./anthropic-provider.js";
import { InMemoryModelProvider } from "./in-memory-provider.js";
import type { ModelProvider } from "./types.js";

export interface ModelProviderFactoryOptions {
  readonly storage?: SqliteStore;
  readonly dryRun?: boolean;
  readonly defaultModel?: string;
}

/**
 * Returns the real `AnthropicModelProvider` when `ANTHROPIC_API_KEY` is set
 * and `dryRun` is false; otherwise returns `InMemoryModelProvider`.
 */
export function createModelProvider(opts: ModelProviderFactoryOptions = {}): ModelProvider {
  const apiKey = process.env["ANTHROPIC_API_KEY"];
  const defaultModel =
    opts.defaultModel ?? process.env["MODEL_DEFAULT"] ?? "claude-sonnet-4-5";

  if (opts.dryRun) {
    logger.info({ reason: "dry-run" }, "ModelProvider: using InMemory");
    return new InMemoryModelProvider({
      ...(opts.storage ? { storage: opts.storage } : {}),
      defaultModel,
    });
  }
  if (!apiKey) {
    logger.info({ reason: "no ANTHROPIC_API_KEY" }, "ModelProvider: using InMemory");
    return new InMemoryModelProvider({
      ...(opts.storage ? { storage: opts.storage } : {}),
      defaultModel,
    });
  }
  logger.info("ModelProvider: using Anthropic");
  return new AnthropicModelProvider({
    apiKey,
    defaultModel,
    ...(opts.storage ? { storage: opts.storage } : {}),
  });
}
