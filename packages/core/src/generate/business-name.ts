import * as cheerio from "cheerio";
import type { CrawledPage } from "../types/crawl.js";

/**
 * Best-effort business-name extractor for a crawled home page. Resolution order:
 *   1. `<meta property="og:site_name">` content,
 *   2. The leading segment of `<title>` (split on `|`, `—`, `-`, `–`, `·`,
 *      capped at 80 chars to avoid full-page titles),
 *   3. A prettified version of the bare domain (e.g. "acme-plumbing" → "Acme Plumbing").
 *
 * `pages` is searched via {@link findHomePage}; both jsonld and llms-txt
 * generators feed it the same crawl + homeUrl pair.
 */
export function extractBusinessName(home: CrawledPage | null, domain: string): string {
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

/** "acme-plumbing.com" → "Acme Plumbing" (no TLD, hyphens → spaces, title-cased). */
export function prettifyDomain(domain: string): string {
  const root = domain.replace(/^www\./, "").split(".")[0] ?? domain;
  return root
    .split(/[-_]/)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(" ");
}
