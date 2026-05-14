import type { Browser, BrowserContext } from "playwright";
import { chromium } from "playwright";
import { CrawlError } from "../errors.js";
import { STATIC_USER_AGENT } from "./static.js";

export interface RenderedFetchResult {
  readonly url: string;
  readonly finalUrl: string;
  readonly status: number;
  readonly html: string;
  readonly renderMs: number;
}

const COOKIE_ACCEPT_SCRIPT = `
(function() {
  function click(sel) { const el = document.querySelector(sel); if (el) (el as any).click(); }
  ['#onetrust-accept-btn-handler',
   '.cybotcookiebotdialogbodybuttonaccept',
   '#CybotCookiebotDialogBodyButtonAccept',
   '.osano-cm-accept-all',
   '#qc-cmp2-summary-buttons button[mode="primary"]',
   'button[aria-label*="Accept" i]',
   'button[id*="accept" i]'].forEach(s => setTimeout(() => click(s), 500));
})();
`;

export class BrowserPool {
  private browser: Browser | null = null;

  async getBrowser(): Promise<Browser> {
    if (!this.browser) {
      this.browser = await chromium.launch({ headless: true });
    }
    return this.browser;
  }

  async close(): Promise<void> {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
    }
  }
}

export async function renderedFetch(
  url: string,
  pool: BrowserPool,
  opts: { timeoutMs?: number; settleMs?: number; userAgent?: string } = {},
): Promise<RenderedFetchResult> {
  const start = Date.now();
  const timeoutMs = opts.timeoutMs ?? 30_000;
  const settleMs = opts.settleMs ?? 2_000;
  const ua = opts.userAgent ?? STATIC_USER_AGENT;

  const browser = await pool.getBrowser();
  let context: BrowserContext | null = null;
  try {
    context = await browser.newContext({
      userAgent: ua,
      viewport: { width: 1280, height: 800 },
    });
    await context.addInitScript(COOKIE_ACCEPT_SCRIPT);
    const page = await context.newPage();
    const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: timeoutMs });
    await page.waitForTimeout(settleMs);
    const html = await page.content();
    const finalUrl = page.url();
    const status = response?.status() ?? 0;
    return { url, finalUrl, status, html, renderMs: Date.now() - start };
  } catch (cause) {
    throw new CrawlError(`Rendered fetch failed for ${url}`, url, cause);
  } finally {
    if (context) await context.close();
  }
}
