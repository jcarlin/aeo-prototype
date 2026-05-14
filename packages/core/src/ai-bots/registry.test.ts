import { describe, expect, it } from "vitest";
import { AI_BOTS, allBotsByCategory, botsInCategory, categorizeBot } from "./registry.js";

describe("ai-bots registry", () => {
  it("categorizes the main AI search bots", () => {
    expect(categorizeBot("OAI-SearchBot")).toBe("search");
    expect(categorizeBot("Claude-SearchBot")).toBe("search");
    expect(categorizeBot("PerplexityBot")).toBe("search");
    expect(categorizeBot("Googlebot")).toBe("search");
  });

  it("categorizes user-fetcher bots", () => {
    expect(categorizeBot("ChatGPT-User")).toBe("user-fetcher");
    expect(categorizeBot("Claude-User")).toBe("user-fetcher");
  });

  it("categorizes training bots", () => {
    expect(categorizeBot("GPTBot")).toBe("training");
    expect(categorizeBot("ClaudeBot")).toBe("training");
    expect(categorizeBot("CCBot")).toBe("training");
  });

  it("categorizes opt-out tokens", () => {
    expect(categorizeBot("Google-Extended")).toBe("opt-out-token");
    expect(categorizeBot("Applebot-Extended")).toBe("opt-out-token");
  });

  it("returns null for unknown UAs", () => {
    expect(categorizeBot("not-a-real-bot")).toBeNull();
  });

  it("is case-insensitive", () => {
    expect(categorizeBot("googlebot")).toBe("search");
    expect(categorizeBot("GOOGLEBOT")).toBe("search");
  });

  it("exports a non-empty registry by category", () => {
    const grouped = allBotsByCategory();
    expect(grouped.search.length).toBeGreaterThan(5);
    expect(grouped["user-fetcher"].length).toBeGreaterThan(2);
    expect(grouped.training.length).toBeGreaterThan(5);
    expect(grouped["opt-out-token"].length).toBe(2);
  });

  it("has at least 15 entries", () => {
    expect(AI_BOTS.length).toBeGreaterThanOrEqual(15);
  });

  it("botsInCategory returns the same as the grouped registry", () => {
    expect(botsInCategory("search").length).toBe(allBotsByCategory().search.length);
  });
});
