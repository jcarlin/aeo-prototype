import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import Handlebars from "handlebars";
import { botsInCategory } from "../ai-bots/registry.js";
import { GenerationError } from "../errors.js";
import type { Policy } from "../types/scan.js";
import type { AssetGenerator, GenerateInput, GeneratedAsset } from "./types.js";

const TEMPLATE_BY_POLICY: Readonly<Record<Policy, string>> = {
  "allow-citations": "allow-citations.hbs",
  "allow-citations-block-training": "allow-citations-block-training.hbs",
  "block-all": "block-all.hbs",
};

function templatesDir(): string {
  // packages/core/dist/generate/robots-txt.js → ../../../../templates/robots-txt
  // packages/core/src/generate/robots-txt.ts → ../../../../templates/robots-txt
  const here = dirname(fileURLToPath(import.meta.url));
  return join(here, "..", "..", "..", "..", "templates", "robots-txt");
}

function loadTemplate(policy: Policy): HandlebarsTemplateDelegate {
  const file = TEMPLATE_BY_POLICY[policy];
  const path = join(templatesDir(), file);
  let body: string;
  try {
    body = readFileSync(path, "utf-8");
  } catch (cause) {
    throw new GenerationError(`Failed to load robots-txt template at ${path}`, "robots-txt", cause);
  }
  return Handlebars.compile(body, { noEscape: true });
}

export const robotsTxtGenerator: AssetGenerator = {
  id: "robots-txt",
  kind: "robots-txt",
  outputPath: "artifacts/robots.txt",
  async generate(input: GenerateInput): Promise<GeneratedAsset> {
    const compiled = loadTemplate(input.policy);
    const sitemapUrl = sitemapUrlOrNull(input);
    const content = compiled({
      domain: input.crawl.domain,
      sitemapUrl,
      searchBots: botsInCategory("search").map((b) => b.ua),
      userFetchers: botsInCategory("user-fetcher").map((b) => b.ua),
      trainingBots: botsInCategory("training").map((b) => b.ua),
    });
    return {
      content: ensureSingleTrailingNewline(content),
      contentType: "text/plain",
      metadata: { policy: input.policy, sitemapUrl },
    };
  },
};

function sitemapUrlOrNull(input: GenerateInput): string | null {
  if (input.crawl.sitemap && input.crawl.sitemap.length > 0) {
    const origin = new URL(input.crawl.homeUrl).origin;
    return `${origin}/sitemap.xml`;
  }
  return null;
}

function ensureSingleTrailingNewline(s: string): string {
  return `${s.replace(/\n+$/, "")}\n`;
}
