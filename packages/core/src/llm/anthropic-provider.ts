import Anthropic from "@anthropic-ai/sdk";
import { LlmError } from "../errors.js";
import type { SqliteStore } from "../storage/sqlite.js";
import type { ScanId } from "../types/scan.js";
import { zodToJsonSchema } from "../util/zod-to-json-schema.js";
import { costUsd } from "./pricing.js";
import type {
  AgentEvent,
  AgentRunOptions,
  GenerateOptions,
  LlmUsage,
  ModelProvider,
} from "./types.js";

export interface AnthropicProviderOptions {
  readonly apiKey: string;
  readonly defaultModel?: string;
  readonly storage?: SqliteStore;
}

export class AnthropicModelProvider implements ModelProvider {
  readonly name = "anthropic";
  readonly defaultModel: string;
  readonly isReal = true;

  private readonly client: Anthropic;
  private readonly storage: SqliteStore | undefined;

  constructor(opts: AnthropicProviderOptions) {
    this.client = new Anthropic({ apiKey: opts.apiKey });
    this.defaultModel = opts.defaultModel ?? "claude-sonnet-4-5";
    this.storage = opts.storage;
  }

  async generate<T>(opts: GenerateOptions<T>): Promise<T> {
    const model = opts.model ?? this.defaultModel;
    const inputSchema = zodToJsonSchema(opts.schema);
    const start = Date.now();

    let response: Anthropic.Message;
    try {
      response = await this.client.messages.create({
        model,
        system: opts.system,
        messages: [{ role: "user", content: opts.user }],
        temperature: opts.temperature ?? 0,
        max_tokens: opts.maxTokens ?? 1024,
        tools: [
          {
            name: "respond",
            description: "Return the structured response matching the requested schema.",
            input_schema: inputSchema as Anthropic.Tool["input_schema"],
          },
        ],
        tool_choice: { type: "tool", name: "respond" },
      });
    } catch (cause) {
      throw new LlmError("Anthropic API call failed", model, cause);
    }

    const latencyMs = Date.now() - start;
    const usage: LlmUsage = {
      model,
      tokensIn: response.usage.input_tokens,
      tokensOut: response.usage.output_tokens,
      costUsd: costUsd(model, response.usage.input_tokens, response.usage.output_tokens),
      latencyMs,
    };
    await this.recordUsage(opts.scanId ?? null, opts.purpose, usage);

    const toolUse = response.content.find(
      (c): c is Anthropic.ToolUseBlock => c.type === "tool_use" && c.name === "respond",
    );
    if (!toolUse) {
      throw new LlmError(
        `Anthropic response did not include the expected 'respond' tool use`,
        model,
      );
    }
    const parsed = opts.schema.safeParse(toolUse.input);
    if (!parsed.success) {
      throw new LlmError(`Tool output did not match schema: ${parsed.error.message}`, model);
    }
    return parsed.data;
  }

  // Phase 2 will wire the Claude Agent SDK loop here; see ARCHITECTURE.md ADR-002.
  // biome-ignore lint/correctness/useYield: intentionally throws until the SDK loop lands
  async *runAgent(_opts: AgentRunOptions): AsyncIterable<AgentEvent> {
    throw new LlmError(
      "AnthropicModelProvider.runAgent is not wired in v1. Use AuditOrchestrator or GeneratorOrchestrator (packages/agents/).",
      this.defaultModel,
    );
  }

  async recordUsage(scanId: ScanId | null, purpose: string, usage: LlmUsage): Promise<void> {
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
    return 0;
  }
}
