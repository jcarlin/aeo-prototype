import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as cheerio from "cheerio";
import Handlebars from "handlebars";
import { z } from "zod";
import { GenerationError } from "../errors.js";
import { logger } from "../observability/logger.js";
import type { CrawledPage } from "../types/crawl.js";
import type { ScanId, Vertical } from "../types/scan.js";
import type { AssetGenerator, GenerateInput, GeneratedAsset } from "./types.js";

const PROMPT_SYSTEM = [
  "You write JSON-LD descriptions for a Schema.org Service entity.",
  "Output a single JSON object with one key `description` (140–160 chars).",
  "Tone: clear, factual, no marketing fluff, no superlatives, no emoji.",
  "Subject is one specific service offered by an SMB; use plain English.",
].join("\n");

const DescriptionSchema = z.object({ description: z.string().min(20).max(220) });

function templatesDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  return join(here, "..", "..", "..", "..", "templates", "jsonld", "verticals");
}

function loadVerticalTemplate(vertical: Vertical): string {
  const path = join(templatesDir(), `${vertical}.json`);
  try {
    return readFileSync(path, "utf-8");
  } catch (cause) {
    throw new GenerationError(`Failed to load JSON-LD template ${path}`, "jsonld", cause);
  }
}

export const jsonldGenerator: AssetGenerator = {
  id: "jsonld",
  kind: "jsonld",
  outputPath: "artifacts/schema.jsonld",
  async generate(input: GenerateInput): Promise<GeneratedAsset> {
    const template = loadVerticalTemplate(input.vertical);
    const compiled = Handlebars.compile(template, { noEscape: true });
    const homePage = findHome(input.crawl.pages, input.crawl.homeUrl);

    const businessName = extractBusinessName(homePage, input.crawl.domain);
    const telephone = extractTelephone(input.crawl.pages) ?? "";
    const { city, state, country } = parseCity(input.city);
    const baseUrl = stripTrailingSlash(input.crawl.homeUrl);

    const rendered = compiled({
      baseUrl,
      businessName,
      telephone,
      city,
      state,
      country,
    });

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rendered);
    } catch (cause) {
      throw new GenerationError("Rendered JSON-LD failed to parse", "jsonld", cause);
    }

    // Optional: LLM-prose service description. Only fired if services extracted.
    const services = extractServiceNames(input.crawl.pages);
    if (services.length > 0) {
      const serviceNodes = await Promise.all(
        services.slice(0, 5).map(async (svc) => buildServiceNode(input, svc, baseUrl)),
      );
      const graph = (parsed["@graph"] as unknown[]) ?? [];
      parsed["@graph"] = [...graph, ...serviceNodes];
    }

    const out = JSON.stringify(parsed, sortKeys, 2);
    return {
      content: `${out}\n`,
      contentType: "application/ld+json",
      metadata: { vertical: input.vertical, businessName, services },
    };
  },
};

async function buildServiceNode(
  input: GenerateInput,
  service: string,
  baseUrl: string,
): Promise<Record<string, unknown>> {
  let description = `${service} services in ${input.city}.`;
  try {
    const result = await input.modelProvider.generate({
      schema: DescriptionSchema,
      purpose: "jsonld-service-description",
      system: PROMPT_SYSTEM,
      user: JSON.stringify({ businessName: input.crawl.domain, service, city: input.city }),
      temperature: 0,
      maxTokens: 200,
      scanId: input.crawl.scanId as ScanId,
    });
    description = result.description;
  } catch (err) {
    logger.warn({ err, service }, "jsonld: LLM service-description failed, using placeholder");
  }
  const slug = service
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return {
    "@type": "Service",
    "@id": `${baseUrl}/#service-${slug}`,
    name: service,
    description,
    provider: { "@id": `${baseUrl}/#organization` },
  };
}

function findHome(pages: readonly CrawledPage[], homeUrl: string): CrawledPage | null {
  const norm = homeUrl.replace(/\/$/, "");
  return pages.find((p) => p.url.replace(/\/$/, "") === norm) ?? null;
}

function extractBusinessName(home: CrawledPage | null, domain: string): string {
  if (!home) return prettifyDomain(domain);
  const $ = cheerio.load(home.renderedHtml ?? home.staticHtml);
  const og = $('meta[property="og:site_name"]').attr("content")?.trim();
  if (og) return og;
  const title = $("title").first().text().trim();
  if (title) {
    const cleaned = title.split(/[|—\-–·]/)[0]?.trim();
    if (cleaned && cleaned.length > 0 && cleaned.length < 80) return cleaned;
  }
  return prettifyDomain(domain);
}

function prettifyDomain(domain: string): string {
  const root = domain.replace(/^www\./, "").split(".")[0] ?? domain;
  return root
    .split(/[-_]/)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(" ");
}

function extractTelephone(pages: readonly CrawledPage[]): string | null {
  const re = /(\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/;
  for (const p of pages) {
    const text = (p.renderedHtml ?? p.staticHtml).slice(0, 50_000);
    const m = text.match(re);
    if (m) return m[0].replace(/\s+/g, " ").trim();
  }
  return null;
}

function extractServiceNames(pages: readonly CrawledPage[]): readonly string[] {
  const found = new Set<string>();
  for (const p of pages) {
    if (/\/services?\//i.test(p.url)) {
      const segment = p.url.split("/").filter(Boolean).pop();
      if (segment) {
        found.add(prettifyDomain(decodeURIComponent(segment)));
      }
    }
  }
  return [...found];
}

function parseCity(input: string): { city: string; state: string; country: string } {
  const m = input.match(/^\s*([^,]+?)\s*,\s*([A-Z]{2})\s*$/);
  if (m) return { city: m[1] ?? input, state: m[2] ?? "", country: "US" };
  return { city: input.trim(), state: "", country: "US" };
}

function stripTrailingSlash(url: string): string {
  return url.replace(/\/$/, "");
}

/** Stable key ordering for deterministic artifact bytes. */
function sortKeys(key: string, value: unknown): unknown {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const sorted: Record<string, unknown> = {};
    const obj = value as Record<string, unknown>;
    // Keep @context, @id, @type first for readability.
    const priority = ["@context", "@id", "@type"];
    for (const k of priority) {
      if (k in obj) sorted[k] = obj[k];
    }
    for (const k of Object.keys(obj).sort()) {
      if (!priority.includes(k)) sorted[k] = obj[k];
    }
    return sorted;
  }
  // unused-var lint for key (keep param to match signature)
  void key;
  return value;
}
