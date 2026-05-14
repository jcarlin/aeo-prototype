import { describe, expect, it } from "vitest";
import { MODEL_PRICING, costUsd, priceFor } from "./pricing.js";

describe("priceFor", () => {
  it("returns the exact entry when the model is known", () => {
    expect(priceFor("claude-sonnet-4-5")).toBe(MODEL_PRICING["claude-sonnet-4-5"]);
  });

  it("falls back to haiku pricing for unknown haiku ids", () => {
    expect(priceFor("claude-haiku-future")).toEqual(MODEL_PRICING["claude-haiku-4-5"]);
  });

  it("falls back to opus pricing for unknown opus ids", () => {
    expect(priceFor("claude-opus-9000")).toEqual(MODEL_PRICING["claude-opus-4-7"]);
  });

  it("defaults to sonnet for unknown models", () => {
    expect(priceFor("not-a-real-model")).toEqual(MODEL_PRICING["claude-sonnet-4-5"]);
  });
});

describe("costUsd", () => {
  it("computes input * inputPrice + output * outputPrice", () => {
    const price = MODEL_PRICING["claude-sonnet-4-5"];
    if (!price) throw new Error("claude-sonnet-4-5 missing from MODEL_PRICING");
    const cost = costUsd("claude-sonnet-4-5", 1000, 2000);
    expect(cost).toBeCloseTo(1000 * price.inputPerToken + 2000 * price.outputPerToken);
  });

  it("returns 0 for 0 tokens", () => {
    expect(costUsd("claude-sonnet-4-5", 0, 0)).toBe(0);
  });
});
