import { logger } from "@aeo/core/observability/logger";
import { AirtableStateStore } from "./airtable.js";
import { GitHubStateStore } from "./github.js";
import { InMemoryStateStore } from "./in-memory.js";
import { MultiplexStateStore } from "./multiplex.js";
import type { StateStore } from "./types.js";

export interface StateStoreFactoryOptions {
  readonly disabled?: boolean;
}

export function createStateStore(opts: StateStoreFactoryOptions = {}): StateStore {
  if (opts.disabled) {
    logger.info("StateStore: using InMemory (--no-state)");
    return new InMemoryStateStore();
  }

  const airtableKey = process.env["AIRTABLE_API_KEY"];
  const baseId = process.env["AIRTABLE_BASE_ID"];

  let primary: StateStore;
  if (airtableKey && baseId) {
    logger.info("StateStore: using Airtable");
    primary = new AirtableStateStore({ apiKey: airtableKey, baseId });
  } else {
    logger.info("StateStore: using InMemory (no AIRTABLE_API_KEY)");
    primary = new InMemoryStateStore();
  }

  const mirrorEnabled = process.env["GITHUB_MIRROR_ENABLED"] === "true";
  if (!mirrorEnabled) return primary;

  const token = process.env["GITHUB_TOKEN"];
  const owner = process.env["GITHUB_OWNER"];
  const repo = process.env["GITHUB_REPO"];
  if (!token || !owner || !repo) {
    logger.warn("GITHUB_MIRROR_ENABLED=true but token/owner/repo missing; skipping mirror");
    return primary;
  }
  logger.info("StateStore: enabling GitHub mirror");
  const mirror = new GitHubStateStore({ token, owner, repo });
  return new MultiplexStateStore(primary, mirror);
}
