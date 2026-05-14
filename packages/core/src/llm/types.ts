import type { z } from "zod";
import type { ScanId } from "../types/scan.js";

export interface LlmUsage {
  readonly model: string;
  readonly tokensIn: number;
  readonly tokensOut: number;
  readonly costUsd: number;
  readonly latencyMs: number;
}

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

export interface AgentTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
  readonly handler: (input: Record<string, unknown>) => Promise<unknown>;
}

export type AgentEvent =
  | { readonly type: "message"; readonly text: string }
  | { readonly type: "tool_use"; readonly tool: string; readonly input: unknown }
  | { readonly type: "tool_result"; readonly tool: string; readonly output: unknown }
  | { readonly type: "usage"; readonly usage: LlmUsage }
  | { readonly type: "final"; readonly text: string; readonly usage: LlmUsage };

export interface ModelProvider {
  readonly name: string;
  readonly defaultModel: string;
  readonly isReal: boolean;
  generate<T>(opts: GenerateOptions<T>): Promise<T>;
  runAgent(opts: AgentRunOptions): AsyncIterable<AgentEvent>;
  recordUsage(scanId: ScanId | null, purpose: string, usage: LlmUsage): Promise<void>;
  totalCostUsd(scanId: ScanId): Promise<number>;
}
