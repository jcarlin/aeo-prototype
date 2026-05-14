import type { CrawledPage } from "../types/crawl.js";

/**
 * Locate the home page in a crawl-result. Falls back through:
 *   1. exact match on trimmed-trailing-slash URL,
 *   2. exact match on the unmodified URL,
 *   3. null if neither matches.
 *
 * Used by audit checks (jsonld, js-render) and generators (jsonld, llms-txt)
 * to pull headline metadata off the home page.
 */
export function findHomePage(pages: readonly CrawledPage[], homeUrl: string): CrawledPage | null {
  const normalized = homeUrl.replace(/\/$/, "");
  return (
    pages.find((p) => p.url.replace(/\/$/, "") === normalized) ??
    pages.find((p) => p.url === homeUrl) ??
    null
  );
}
