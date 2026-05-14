import { z } from "zod";
import { logger } from "../observability/logger.js";
import type { CrawledPage } from "../types/crawl.js";
import type { ScanId } from "../types/scan.js";
import type { AssetGenerator, GenerateInput, GeneratedAsset } from "./types.js";

const PROMPT_SYSTEM = [
  "You write per-URL glosses for an llms.txt index.",
  "Each gloss describes what an AI agent would find at the URL.",
  "Tone: factual, concrete, ≤ 80 chars, no marketing language.",
  "Input is a JSON object with `urls`: list of {url, title, snippet}.",
  "Output JSON: { glosses: [{ url, gloss }] } — one entry per input url.",
].join("\n");

const GlossesSchema = z.object({
  glosses: z.array(z.object({ url: z.string(), gloss: z.string().min(3).max(160) })),
});

interface GroupedUrls {
  readonly section: string;
  readonly entries: ReadonlyArray<{ url: string; title: string; snippet: string }>;
}

export const llmsTxtGenerator: AssetGenerator = {
  id: "llms-txt",
  kind: "llms-txt",
  outputPath: "artifacts/llms.txt",
  async generate(input: GenerateInput): Promise<GeneratedAsset> {
    const groups = groupPages(input.crawl.pages, input.crawl.homeUrl);
    const businessName = extractBusinessName(input.crawl.pages, input.crawl.homeUrl);
    const summary = `${businessName} — ${input.vertical} serving ${input.city}.`;

    // Get LLM glosses (one batch per section to keep payloads small)
    const allEntries: Array<{ url: string; title: string; gloss: string; section: string }> = [];
    for (const group of groups) {
      const glosses = await glossesFor(group, input);
      for (const e of group.entries) {
        const found = glosses.find((g) => g.url === e.url);
        allEntries.push({ ...e, section: group.section, gloss: found?.gloss ?? e.snippet });
      }
    }

    const lines: string[] = [];
    lines.push(`# ${businessName}`, "");
    lines.push(`> ${summary}`, "");
    for (const group of groups) {
      lines.push(`## ${group.section}`, "");
      for (const e of group.entries) {
        const gloss = allEntries.find((a) => a.url === e.url)?.gloss ?? e.snippet;
        lines.push(`- [${e.title}](${e.url}): ${gloss}`);
      }
      lines.push("");
    }
    return {
      content: lines.join("\n"),
      contentType: "text/plain",
      metadata: { sectionCount: groups.length },
    };
  },
};

async function glossesFor(
  group: GroupedUrls,
  input: GenerateInput,
): Promise<readonly { url: string; gloss: string }[]> {
  if (group.entries.length === 0) return [];
  try {
    const result = await input.modelProvider.generate({
      schema: GlossesSchema,
      purpose: "llms-txt-glosses",
      system: PROMPT_SYSTEM,
      user: JSON.stringify({ urls: group.entries }),
      temperature: 0,
      maxTokens: Math.max(512, group.entries.length * 80),
      scanId: input.crawl.scanId as ScanId,
    });
    return result.glosses;
  } catch (err) {
    logger.warn({ err, section: group.section }, "llms-txt: LLM glosses failed, using titles");
    return group.entries.map((e) => ({ url: e.url, gloss: e.title }));
  }
}

function groupPages(pages: readonly CrawledPage[], homeUrl: string): readonly GroupedUrls[] {
  const main: GroupedUrls["entries"][number][] = [];
  const services: GroupedUrls["entries"][number][] = [];
  const blog: GroupedUrls["entries"][number][] = [];
  const other: GroupedUrls["entries"][number][] = [];
  const normalizedHome = homeUrl.replace(/\/$/, "");

  for (const p of pages) {
    const entry = {
      url: p.url,
      title: extractTitle(p),
      snippet: extractSnippet(p),
    };
    const path = new URL(p.url).pathname;
    if (p.url.replace(/\/$/, "") === normalizedHome || path === "/" || path === "/about") {
      main.push(entry);
    } else if (/\/services?\//i.test(path) || /\/service\b/.test(path)) {
      services.push(entry);
    } else if (/\/blog|\/news|\/insights|\/articles?/i.test(path)) {
      blog.push(entry);
    } else {
      other.push(entry);
    }
  }

  const groups: GroupedUrls[] = [];
  if (main.length > 0) groups.push({ section: "Main", entries: main });
  if (services.length > 0) groups.push({ section: "Services", entries: services });
  if (blog.length > 0) groups.push({ section: "Blog & insights", entries: blog });
  if (other.length > 0) groups.push({ section: "Other", entries: other });
  return groups;
}

function extractTitle(page: CrawledPage): string {
  const html = page.renderedHtml ?? page.staticHtml;
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (m && m[1]) return m[1].trim().slice(0, 80);
  return page.url;
}

function extractSnippet(page: CrawledPage): string {
  const html = page.renderedHtml ?? page.staticHtml;
  const m = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i);
  return m && m[1] ? m[1].trim().slice(0, 160) : "Page on site.";
}

function extractBusinessName(pages: readonly CrawledPage[], homeUrl: string): string {
  const normalizedHome = homeUrl.replace(/\/$/, "");
  const home = pages.find((p) => p.url.replace(/\/$/, "") === normalizedHome) ?? pages[0];
  if (!home) return "Site";
  const html = home.renderedHtml ?? home.staticHtml;
  const og = html.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)/i);
  if (og && og[1]) return og[1].trim();
  const t = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (t && t[1]) return t[1].split(/[|—\-–·]/)[0]?.trim() ?? "Site";
  return "Site";
}
