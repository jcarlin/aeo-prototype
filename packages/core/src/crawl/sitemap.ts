import * as cheerio from "cheerio";
import type { SitemapEntry } from "../types/crawl.js";
import { staticFetch } from "./static.js";

const SITEMAP_CANDIDATES = ["/sitemap.xml", "/sitemap_index.xml", "/sitemap-index.xml"];

export interface SitemapResult {
  readonly url: string | null;
  readonly entries: readonly SitemapEntry[];
  readonly source: "sitemap" | "bfs-fallback" | "none";
}

export async function discoverSitemap(origin: string): Promise<SitemapResult> {
  const root = origin.replace(/\/$/, "");
  for (const path of SITEMAP_CANDIDATES) {
    const url = `${root}${path}`;
    const entries = await tryFetchSitemap(url);
    if (entries && entries.length > 0) {
      return { url, entries, source: "sitemap" };
    }
  }
  return { url: null, entries: [], source: "none" };
}

async function tryFetchSitemap(url: string): Promise<SitemapEntry[] | null> {
  try {
    const res = await staticFetch(url, { timeoutMs: 10_000 });
    if (res.status < 200 || res.status >= 300) return null;
    return parseSitemapXml(res.body);
  } catch {
    return null;
  }
}

export function parseSitemapXml(xml: string): SitemapEntry[] {
  const entries: SitemapEntry[] = [];
  const $ = cheerio.load(xml, { xmlMode: true });
  // Sitemap index: <sitemapindex><sitemap><loc>...</loc></sitemap>...</sitemapindex>
  // Sitemap: <urlset><url><loc>...</loc><lastmod>...</lastmod></url>...</urlset>
  $("url").each((_, el) => {
    const $el = $(el);
    const loc = $el.find("loc").first().text().trim();
    if (!loc) return;
    const lastmod = $el.find("lastmod").first().text().trim() || undefined;
    const priorityStr = $el.find("priority").first().text().trim();
    const entry: SitemapEntry = {
      url: loc,
      ...(lastmod ? { lastmod } : {}),
      ...(priorityStr ? { priority: Number.parseFloat(priorityStr) } : {}),
    };
    entries.push(entry);
  });
  // Don't recursively fetch sitemap indexes in v1 — adds complexity; flat sitemap is the SMB norm.
  $("sitemap > loc").each((_, el) => {
    const loc = $(el).text().trim();
    if (loc) entries.push({ url: loc });
  });
  return entries;
}
