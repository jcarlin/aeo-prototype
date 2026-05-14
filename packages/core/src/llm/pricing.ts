// Prices are USD per 1M tokens. Source: Anthropic pricing page as of 2026-05.
// Values stored as $/token (price-per-1M ÷ 1_000_000) for direct multiplication.
export interface ModelPrice {
  readonly inputPerToken: number;
  readonly outputPerToken: number;
}

export const MODEL_PRICING: Readonly<Record<string, ModelPrice>> = {
  "claude-sonnet-4-5": { inputPerToken: 3 / 1_000_000, outputPerToken: 15 / 1_000_000 },
  "claude-sonnet-4-6": { inputPerToken: 3 / 1_000_000, outputPerToken: 15 / 1_000_000 },
  "claude-haiku-4-5": { inputPerToken: 1 / 1_000_000, outputPerToken: 5 / 1_000_000 },
  "claude-haiku-4-5-20251001": { inputPerToken: 1 / 1_000_000, outputPerToken: 5 / 1_000_000 },
  "claude-opus-4-6": { inputPerToken: 15 / 1_000_000, outputPerToken: 75 / 1_000_000 },
  "claude-opus-4-7": { inputPerToken: 15 / 1_000_000, outputPerToken: 75 / 1_000_000 },
};

export function priceFor(model: string): ModelPrice {
  const exact = MODEL_PRICING[model];
  if (exact) return exact;
  if (model.includes("haiku")) return MODEL_PRICING["claude-haiku-4-5"] as ModelPrice;
  if (model.includes("opus")) return MODEL_PRICING["claude-opus-4-7"] as ModelPrice;
  return MODEL_PRICING["claude-sonnet-4-5"] as ModelPrice;
}

export function costUsd(model: string, tokensIn: number, tokensOut: number): number {
  const p = priceFor(model);
  return p.inputPerToken * tokensIn + p.outputPerToken * tokensOut;
}
