import type { z } from "zod";
import type { ScanId } from "../types/scan.js";

/** Per-call token and cost telemetry, written to SQLite `llm_calls` table. */
export interface LlmUsage {
  readonly model: string;
  readonly tokensIn: number;
  readonly tokensOut: number;
  readonly costUsd: number;
  readonly latencyMs: number;
}

/**
 * Arguments to `ModelProvider.generate()`. The provider must validate the
 * model's output against `schema` and reject (throwing {@link LlmError})
 * on parse failure. `purpose` is a free-form tag like
 * "jsonld-service-description" used for cost attribution.
 */
export interface GenerateOptions<T> {
  readonly schema: z.ZodSchema<T>;
  readonly system: string;
  readonly user: string;
  readonly purpose: string;
  readonly model?: string;
  readonly temperature?: number;
  readonly maxTokens?: number;
  readonly scanId?: ScanId;
}

/** Arguments to `ModelProvider.runAgent()` — the Phase-2 tool-use entry point. */
export interface AgentRunOptions {
  readonly subagent: "audit" | "generate";
  readonly system: string;
  readonly user: string;
  readonly purpose: string;
  readonly scanId?: ScanId;
  readonly model?: string;
  readonly tools?: readonly AgentTool[];
  readonly maxTurns?: number;
}

/**
 * MCP-style tool definition. `inputSchema` is plain JSON Schema (not zod)
 * so the same shape works for Claude, Vercel AI SDK, and OpenAI function
 * calling — per AGENTS.md §5.3.
 */
export interface AgentTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
  readonly handler: (input: Record<string, unknown>) => Promise<unknown>;
}

/**
 * Discriminated union of events that come out of `ModelProvider.runAgent()`.
 * `usage` may fire multiple times during a multi-step agent loop; `final`
 * is the terminal event with the cumulative usage record.
 */
export type AgentEvent =
  | { readonly type: "message"; readonly text: string }
  | { readonly type: "tool_use"; readonly tool: string; readonly input: unknown }
  | { readonly type: "tool_result"; readonly tool: string; readonly output: unknown }
  | { readonly type: "usage"; readonly usage: LlmUsage }
  | { readonly type: "final"; readonly text: string; readonly usage: LlmUsage };

/**
 * The single LLM boundary. Every model call in the codebase passes
 * through one of these — see AGENTS.md §5.1 for the rationale.
 *
 * Implementations:
 *  - `AnthropicModelProvider` — real, billed.
 *  - `InMemoryModelProvider` — fixture-driven, used in `--dry-run` and tests.
 */
export interface ModelProvider {
  readonly name: string;
  readonly defaultModel: string;
  readonly isReal: boolean;
  generate<T>(opts: GenerateOptions<T>): Promise<T>;
  runAgent(opts: AgentRunOptions): AsyncIterable<AgentEvent>;
  recordUsage(scanId: ScanId | null, purpose: string, usage: LlmUsage): Promise<void>;
  totalCostUsd(scanId: ScanId): Promise<number>;
}
