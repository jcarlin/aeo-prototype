import { CrawlError } from "../errors.js";

export interface StaticFetchResult {
  readonly url: string;
  readonly finalUrl: string;
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  readonly fetchMs: number;
}

export const STATIC_USER_AGENT = "AEOAuditor/1.0 (+https://aeo-pipeline/bot)";

/**
 * Uses Node 22's native fetch (which IS undici under the hood). Follows
 * redirects, exposes a clean Headers interface, and keeps the call site small.
 */
export async function staticFetch(
  url: string,
  opts: { timeoutMs?: number; userAgent?: string } = {},
): Promise<StaticFetchResult> {
  const start = Date.now();
  const ua = opts.userAgent ?? STATIC_USER_AGENT;
  const timeoutMs = opts.timeoutMs ?? 15_000;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "user-agent": ua,
        accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "accept-language": "en-US,en;q=0.9",
      },
    });
    const headers: Record<string, string> = {};
    response.headers.forEach((v, k) => {
      headers[k] = v;
    });
    const body = await response.text();
    return {
      url,
      finalUrl: response.url,
      status: response.status,
      headers,
      body,
      fetchMs: Date.now() - start,
    };
  } catch (cause) {
    throw new CrawlError(`Static fetch failed for ${url}`, url, cause);
  } finally {
    clearTimeout(timer);
  }
}
