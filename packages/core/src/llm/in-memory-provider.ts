import { z } from "zod";
import { LlmError } from "../errors.js";
import type { SqliteStore } from "../storage/sqlite.js";
import type { ScanId } from "../types/scan.js";
import type {
  AgentEvent,
  AgentRunOptions,
  GenerateOptions,
  LlmUsage,
  ModelProvider,
} from "./types.js";

/**
 * Fixture map: purpose -> generator function. The factory uses a small set of
 * built-in handlers keyed by `purpose` so generators don't need real API access
 * for unit tests or --dry-run runs.
 */
export type FixtureGenerator = (input: { system: string; user: string }) => unknown;

export interface InMemoryProviderOptions {
  readonly storage?: SqliteStore;
  readonly fixtures?: Readonly<Record<string, FixtureGenerator>>;
  readonly defaultModel?: string;
}

const DEFAULT_FIXTURES: Readonly<Record<string, FixtureGenerator>> = {
  "jsonld-service-description": () => ({
    description: "Professional services delivered with experience and care for local customers.",
  }),
  "llms-txt-glosses": ({ user }) => {
    const urlMatch = user.match(/"url":\s*"([^"]+)"/g) ?? [];
    return {
      glosses: urlMatch.slice(0, 50).map((m) => ({
        url: m.replace(/.*"([^"]+)".*/, "$1"),
        gloss: "Page summary placeholder for AI agents.",
      })),
    };
  },
  "audit-clarification": () => ({ severity: "warn", note: "Mock clarification." }),
};

export class InMemoryModelProvider implements ModelProvider {
  readonly name = "in-memory";
  readonly defaultModel: string;
  readonly isReal = false;

  private readonly fixtures: Readonly<Record<string, FixtureGenerator>>;
  private readonly storage: SqliteStore | undefined;
  private readonly costByScan = new Map<ScanId, number>();

  constructor(opts: InMemoryProviderOptions = {}) {
    this.defaultModel = opts.defaultModel ?? "in-memory-mock";
    this.fixtures = { ...DEFAULT_FIXTURES, ...(opts.fixtures ?? {}) };
    this.storage = opts.storage;
  }

  async generate<T>(opts: GenerateOptions<T>): Promise<T> {
    const fixture = this.fixtures[opts.purpose];
    if (!fixture) {
      throw new LlmError(
        `InMemoryModelProvider has no fixture for purpose '${opts.purpose}'. ` +
          `Register one via fixtures: { '${opts.purpose}': ({system,user}) => (...) }`,
        this.defaultModel,
      );
    }
    const raw = fixture({ system: opts.system, user: opts.user });
    const parsed = opts.schema.safeParse(raw);
    if (!parsed.success) {
      throw new LlmError(
        `InMemory fixture for '${opts.purpose}' returned data that does not match schema: ${
          parsed.error.message
        }`,
        this.defaultModel,
      );
    }
    await this.recordUsage(opts.scanId ?? null, opts.purpose, {
      model: this.defaultModel,
      tokensIn: 0,
      tokensOut: 0,
      costUsd: 0,
      latencyMs: 1,
    });
    return parsed.data;
  }

  // biome-ignore lint/correctness/useYield: returns an async iterable; events come from delegate calls
  async *runAgent(opts: AgentRunOptions): AsyncIterable<AgentEvent> {
    // Walk through tools by routing the entire prompt through `generate`, then
    // emit a single message + final event. Tests that need richer event streams
    // can construct an event-stream fixture; this default is enough to drive
    // the orchestrators in --dry-run.
    const usage: LlmUsage = {
      model: this.defaultModel,
      tokensIn: 0,
      tokensOut: 0,
      costUsd: 0,
      latencyMs: 1,
    };
    await this.recordUsage(opts.scanId ?? null, opts.purpose, usage);
    const text = `[in-memory ${opts.subagent} agent result for purpose=${opts.purpose}]`;
    yield { type: "message", text };
    yield { type: "usage", usage };
    yield { type: "final", text, usage };
  }

  async recordUsage(scanId: ScanId | null, purpose: string, usage: LlmUsage): Promise<void> {
    if (scanId !== null) {
      this.costByScan.set(scanId, (this.costByScan.get(scanId) ?? 0) + usage.costUsd);
    }
    if (this.storage) {
      this.storage.insertLlmCall({
        scanId,
        model: usage.model,
        purpose,
        tokensIn: usage.tokensIn,
        tokensOut: usage.tokensOut,
        costUsd: usage.costUsd,
        latencyMs: usage.latencyMs,
      });
    }
  }

  async totalCostUsd(scanId: ScanId): Promise<number> {
    if (this.storage) return this.storage.totalCostUsd(scanId);
    return this.costByScan.get(scanId) ?? 0;
  }
}

/** Helper for tests: build a provider with a one-off fixture. */
export function fixtureProvider<T>(
  purpose: string,
  schema: z.ZodSchema<T>,
  generator: (input: { system: string; user: string }) => T,
  opts: Omit<InMemoryProviderOptions, "fixtures"> = {},
): InMemoryModelProvider {
  return new InMemoryModelProvider({
    ...opts,
    fixtures: {
      [purpose]: (input) => {
        const result = generator(input);
        schema.parse(result);
        return result;
      },
    },
  });
}
