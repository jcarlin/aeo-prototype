import * as cheerio from "cheerio";
import { logger } from "../observability/logger.js";
import type { SqliteStore } from "../storage/sqlite.js";
import type { CrawlResult, CrawledPage, SitemapEntry } from "../types/crawl.js";
import type { ScanId } from "../types/scan.js";
import { fingerprintCmsFromHtmlSamples } from "../cms/fingerprint.js";
import { sha256 } from "../util/hash.js";
import { compareRenderings, isContentRich } from "./compare.js";
import { BrowserPool, renderedFetch } from "./rendered.js";
import { fetchRobots } from "./robots.js";
import { discoverSitemap } from "./sitemap.js";
import { staticFetch } from "./static.js";

export interface CrawlOptions {
  readonly scanId: ScanId;
  readonly maxPages?: number;
  readonly skipRender?: boolean;
  readonly storage?: SqliteStore;
  readonly concurrency?: number;
}

export async function crawlSite(urlOrDomain: string, opts: CrawlOptions): Promise<CrawlResult> {
  const maxPages = opts.maxPages ?? 25;
  const skipRender = opts.skipRender ?? false;
  const concurrency = opts.concurrency ?? 5;

  const homeUrl = urlOrDomain.match(/^https?:\/\//)
    ? urlOrDomain.replace(/\/$/, "")
    : `https://${urlOrDomain.replace(/\/$/, "")}`;
  const parsed = new URL(homeUrl);
  const origin = parsed.origin;
  const domain = parsed.hostname.replace(/^www\./, "");
  const log = logger.child({ scanId: opts.scanId, domain });

  log.info("crawl: starting");

  const [robots, sitemap] = await Promise.all([fetchRobots(origin), discoverSitemap(origin)]);
  log.info({ robotsBytes: robots.text?.length ?? 0, sitemapEntries: sitemap.entries.length },
    "crawl: robots+sitemap fetched");

  const urls = await selectUrls(homeUrl, sitemap.entries, maxPages);
  log.info({ count: urls.length }, "crawl: url list assembled");

  const pool = new BrowserPool();
  try {
    const pages = await crawlInBatches(urls, concurrency, async (url) => {
      const ctx: { skipRender: boolean; scanId: ScanId; storage?: SqliteStore } = {
        skipRender,
        scanId: opts.scanId,
      };
      if (opts.storage) ctx.storage = opts.storage;
      return crawlOne(url, pool, ctx);
    });

    const successfulPages = pages.filter((p): p is CrawledPage => p !== null);
    const jsOnlyCount = successfulPages.filter((p) => p.jsOnly).length;
    const jsOnlyPct = successfulPages.length > 0
      ? Math.round((jsOnlyCount / successfulPages.length) * 100)
      : 0;

    const cms = fingerprintCmsFromHtmlSamples(
      successfulPages
        .map((p) => p.renderedHtml ?? p.staticHtml)
        .slice(0, 5),
    );

    log.info({ pages: successfulPages.length, jsOnlyPct, cms: cms.name }, "crawl: complete");

    return {
      scanId: opts.scanId,
      domain,
      homeUrl,
      pages: successfulPages,
      robotsTxt: robots.text,
      sitemap: sitemap.entries.length > 0 ? sitemap.entries : null,
      cms,
      jsOnlyPct,
    };
  } finally {
    await pool.close();
  }
}

async function selectUrls(
  homeUrl: string,
  sitemapEntries: readonly SitemapEntry[],
  max: number,
): Promise<string[]> {
  const out = new Set<string>();
  out.add(homeUrl);
  for (const entry of sitemapEntries) {
    if (out.size >= max) break;
    out.add(entry.url);
  }
  if (out.size < max) {
    const bfs = await bfsFromHome(homeUrl, max - out.size, out);
    for (const u of bfs) out.add(u);
  }
  return Array.from(out).slice(0, max);
}

async function bfsFromHome(
  homeUrl: string,
  remaining: number,
  exclude: Set<string>,
): Promise<string[]> {
  const found = new Set<string>();
  try {
    const home = await staticFetch(homeUrl, { timeoutMs: 10_000 });
    if (home.status >= 200 && home.status < 300) {
      const $ = cheerio.load(home.body);
      const origin = new URL(homeUrl).origin;
      $("a[href]").each((_, el) => {
        if (found.size >= remaining) return false;
        const href = $(el).attr("href");
        if (!href) return;
        try {
          const abs = new URL(href, homeUrl).toString();
          if (!abs.startsWith(origin)) return;
          if (abs.includes("#") || abs.match(/\.(jpg|png|gif|pdf|zip|mp4|svg|webp)(\?|$)/i)) return;
          const noHash = abs.split("#")[0]!;
          if (exclude.has(noHash) || found.has(noHash)) return;
          found.add(noHash);
        } catch {
          // ignore invalid hrefs
        }
        return;
      });
    }
  } catch {
    // ignore — best effort
  }
  return Array.from(found);
}

async function crawlInBatches<T, R>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let idx = 0;
  const workers: Promise<void>[] = [];
  for (let w = 0; w < concurrency; w++) {
    workers.push(
      (async () => {
        while (true) {
          const i = idx++;
          if (i >= items.length) return;
          // biome-ignore lint/style/noNonNullAssertion: index bounded by items.length above
          results[i] = await fn(items[i]!);
        }
      })(),
    );
  }
  await Promise.all(workers);
  return results;
}

async function crawlOne(
  url: string,
  pool: BrowserPool,
  ctx: { skipRender: boolean; scanId: ScanId; storage?: SqliteStore },
): Promise<CrawledPage | null> {
  try {
    const staticRes = await staticFetch(url, { timeoutMs: 15_000 });
    if (staticRes.status < 200 || staticRes.status >= 400) {
      logger.warn({ url, status: staticRes.status }, "crawl: non-2xx static fetch");
      return null;
    }
    const rich = isContentRich(staticRes.body);
    let renderedHtml: string | null = null;
    let renderMs: number | null = null;
    if (!ctx.skipRender && (!rich.rich || mightBeHydrated(staticRes.body))) {
      try {
        const rendered = await renderedFetch(url, pool, { timeoutMs: 30_000 });
        renderedHtml = rendered.html;
        renderMs = rendered.renderMs;
      } catch (err) {
        logger.warn({ url, err: (err as Error).message }, "crawl: render failed; using static");
      }
    }

    const cmp = compareRenderings(staticRes.body, renderedHtml);
    const fetchedAt = new Date().toISOString();
    const page: CrawledPage = {
      url,
      statusCode: staticRes.status,
      staticHtml: staticRes.body,
      renderedHtml,
      staticTextLen: cmp.staticTextLen,
      renderedTextLen: renderedHtml ? cmp.renderedTextLen : null,
      mode: cmp.mode,
      jsOnly: cmp.mode === "js-only",
      renderMs,
      fetchedAt,
    };

    if (ctx.storage) {
      ctx.storage.insertCrawlPage({
        scanId: ctx.scanId,
        url,
        statusCode: staticRes.status,
        staticHtmlSha256: sha256(staticRes.body),
        renderedHtmlSha256: renderedHtml ? sha256(renderedHtml) : null,
        staticTextLen: cmp.staticTextLen,
        renderedTextLen: renderedHtml ? cmp.renderedTextLen : null,
        mode: cmp.mode,
        jsOnly: page.jsOnly,
        renderMs,
        fetchedAt,
      });
    }

    return page;
  } catch (err) {
    logger.warn({ url, err: (err as Error).message }, "crawl: page failed");
    return null;
  }
}

function mightBeHydrated(html: string): boolean {
  return /__NEXT_DATA__|data-reactroot|ng-version|window\.Wix|Static\.SQUARESPACE_CONTEXT|data-wf-page/.test(
    html,
  );
}
