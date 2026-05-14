import { z } from "zod";
import { findHomePage } from "../crawl/find-home.js";
import { logger } from "../observability/logger.js";
import type { CrawledPage } from "../types/crawl.js";
import { extractBusinessName } from "./business-name.js";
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
    const home =
      findHomePage(input.crawl.pages, input.crawl.homeUrl) ?? input.crawl.pages[0] ?? null;
    const businessName = extractBusinessName(home, input.crawl.domain);
    const summary = `${businessName} — ${input.vertical} serving ${input.city}.`;

    const lines: string[] = [];
    lines.push(`# ${businessName}`, "");
    lines.push(`> ${summary}`, "");
    // One LLM batch per section, then emit Markdown link items inline.
    // Glosses are keyed by URL inside each section so a single lookup beats
    // a cross-section .find() pass.
    for (const group of groups) {
      const glosses = await glossesFor(group, input);
      const glossByUrl = new Map(glosses.map((g) => [g.url, g.gloss]));
      lines.push(`## ${group.section}`, "");
      for (const e of group.entries) {
        const gloss = glossByUrl.get(e.url) ?? e.snippet;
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
      scanId: input.crawl.scanId,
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
  if (m?.[1]) return m[1].trim().slice(0, 80);
  return page.url;
}

function extractSnippet(page: CrawledPage): string {
  const html = page.renderedHtml ?? page.staticHtml;
  const m = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i);
  return m?.[1] ? m[1].trim().slice(0, 160) : "Page on site.";
}
