export type BotCategory = "search" | "user-fetcher" | "training" | "opt-out-token";

export interface BotRegistryEntry {
  readonly ua: string;
  readonly category: BotCategory;
  readonly description: string;
}

/**
 * Curated registry of AI bot user-agents. Categories per AEO-RUBRIC.md §1.
 * Phase 2 will sync this from https://github.com/ai-robots-txt/ai.robots.txt.
 */
export const AI_BOTS: readonly BotRegistryEntry[] = [
  // Search bots — must be allowed for AI citations
  { ua: "OAI-SearchBot", category: "search", description: "ChatGPT Search index" },
  { ua: "Claude-SearchBot", category: "search", description: "Claude Search index" },
  { ua: "PerplexityBot", category: "search", description: "Perplexity index" },
  { ua: "Googlebot", category: "search", description: "Google index (also Gemini/AI Overviews)" },
  { ua: "Bingbot", category: "search", description: "Bing index (also Copilot)" },
  { ua: "Applebot", category: "search", description: "Apple search" },
  { ua: "DuckAssistBot", category: "search", description: "DuckDuckGo AI assist" },
  { ua: "Meta-ExternalAgent", category: "search", description: "Meta external fetch" },
  { ua: "YouBot", category: "search", description: "You.com search/chat" },
  { ua: "Amazonbot", category: "search", description: "Amazon assistant fetch" },

  // User-fetcher bots — fetched on user request; should be allowed
  { ua: "ChatGPT-User", category: "user-fetcher", description: "ChatGPT user-initiated fetch" },
  { ua: "Claude-User", category: "user-fetcher", description: "Claude user-initiated fetch" },
  { ua: "Perplexity-User", category: "user-fetcher", description: "Perplexity user fetch" },
  { ua: "MistralAI-User", category: "user-fetcher", description: "Mistral user-initiated fetch" },

  // Training crawlers — policy choice
  { ua: "GPTBot", category: "training", description: "OpenAI training" },
  { ua: "ClaudeBot", category: "training", description: "Anthropic training" },
  { ua: "CCBot", category: "training", description: "Common Crawl" },
  { ua: "Bytespider", category: "training", description: "ByteDance training" },
  { ua: "anthropic-ai", category: "training", description: "Anthropic (legacy)" },
  { ua: "cohere-ai", category: "training", description: "Cohere training" },
  { ua: "Diffbot", category: "training", description: "Diffbot training" },
  { ua: "AI2Bot", category: "training", description: "AI2 training" },
  { ua: "DeepSeekBot", category: "training", description: "DeepSeek training" },

  // Opt-out tokens — not crawlers, opt-out signals
  { ua: "Google-Extended", category: "opt-out-token", description: "Gemini training opt-out" },
  {
    ua: "Applebot-Extended",
    category: "opt-out-token",
    description: "Apple Intelligence training opt-out",
  },
];

const BY_UA = new Map<string, BotRegistryEntry>(AI_BOTS.map((b) => [b.ua.toLowerCase(), b]));

export function categorizeBot(ua: string): BotCategory | null {
  return BY_UA.get(ua.toLowerCase())?.category ?? null;
}

export function botsInCategory(category: BotCategory): readonly BotRegistryEntry[] {
  return AI_BOTS.filter((b) => b.category === category);
}

export function allBotsByCategory(): Readonly<Record<BotCategory, readonly BotRegistryEntry[]>> {
  return {
    search: botsInCategory("search"),
    "user-fetcher": botsInCategory("user-fetcher"),
    training: botsInCategory("training"),
    "opt-out-token": botsInCategory("opt-out-token"),
  };
}
