import type { AuditFinding } from "../../types/audit.js";
import type { CrawledPage } from "../../types/crawl.js";
import type { AuditCheck, AuditInput } from "../types.js";

const CHECK_ID = "js-render";
const WEIGHT = 35;

/**
 * The headline AEO finding. Most SMB sites that get poor AI citations have a
 * trivial cause: their content is JavaScript-rendered, and ChatGPT/Claude/
 * Perplexity all do single-fetch HTTP without executing JavaScript. This check
 * measures how much of the site is invisible to them.
 */
const jsRenderCheck: AuditCheck = {
  id: CHECK_ID,
  name: "JavaScript-rendered content visibility",
  weight: WEIGHT,
  async run(input: AuditInput): Promise<readonly AuditFinding[]> {
    const { pages, homeUrl, jsOnlyPct } = input.crawl;
    if (pages.length === 0) {
      return [
        {
          checkId: CHECK_ID,
          severity: "warn",
          pointsEarned: 18,
          pointsPossible: WEIGHT,
          message: "No pages were crawled — JS-render visibility cannot be measured.",
        },
      ];
    }

    const home = findHome(pages, homeUrl);
    const homeJsOnly = home?.jsOnly ?? false;
    const jsOnlyCount = pages.filter((p) => p.jsOnly).length;
    const firstPage = pages[0];
    const examplePage = pickExampleJsOnlyPage(pages) ?? home ?? firstPage;
    if (!examplePage) {
      throw new Error("js-render: pages array is empty after non-empty guard (unreachable)");
    }

    const exampleStaticLen = examplePage.staticTextLen;
    const exampleRenderedLen = examplePage.renderedTextLen ?? examplePage.staticTextLen;
    const invisiblePct =
      exampleRenderedLen > 0
        ? Math.round(((exampleRenderedLen - exampleStaticLen) / exampleRenderedLen) * 100)
        : 0;

    let severity: AuditFinding["severity"];
    let pointsEarned: number;
    if (homeJsOnly) {
      severity = "fail";
      pointsEarned = 5;
    } else if (jsOnlyPct >= 80) {
      severity = "fail";
      pointsEarned = 7;
    } else if (jsOnlyPct >= 30) {
      severity = "warn";
      pointsEarned = 18;
    } else if (jsOnlyPct >= 5) {
      severity = "info";
      pointsEarned = 28;
    } else {
      severity = "pass";
      pointsEarned = WEIGHT;
    }

    const headline =
      severity === "pass"
        ? `Your content is visible to AI agents. ${pages.length - jsOnlyCount}/${pages.length} pages are readable without running JavaScript.`
        : `When ChatGPT fetches ${examplePage.url}, it receives ${exampleStaticLen.toLocaleString()} characters of content. Your rendered page contains ${exampleRenderedLen.toLocaleString()} characters. ${invisiblePct}% of that page's content is invisible to AI agents. Site-wide, ${jsOnlyCount}/${pages.length} (${jsOnlyPct}%) of pages are JS-only.`;

    return [
      {
        checkId: CHECK_ID,
        severity,
        pointsEarned,
        pointsPossible: WEIGHT,
        message: headline,
        remediation: severity === "pass" ? undefined : remediationCopy(input.crawl.cms.name),
        evidence: {
          pagesAnalyzed: pages.length,
          jsOnlyCount,
          jsOnlyPct,
          homePageJsOnly: homeJsOnly,
          examplePage: {
            url: examplePage.url,
            staticTextLen: exampleStaticLen,
            renderedTextLen: examplePage.renderedTextLen,
            mode: examplePage.mode,
            invisiblePct,
          },
          cms: input.crawl.cms,
        },
      },
    ];
  },
};

export default jsRenderCheck;

function findHome(pages: readonly CrawledPage[], homeUrl: string): CrawledPage | null {
  const normalized = homeUrl.replace(/\/$/, "");
  return (
    pages.find((p) => p.url.replace(/\/$/, "") === normalized) ??
    pages.find((p) => p.url === homeUrl) ??
    null
  );
}

function pickExampleJsOnlyPage(pages: readonly CrawledPage[]): CrawledPage | null {
  const candidates = pages.filter((p) => p.jsOnly && p.renderedTextLen !== null);
  if (candidates.length === 0) return null;
  // Prefer the example with the biggest gap between static and rendered.
  return candidates.reduce((best, p) => {
    const gap = (p.renderedTextLen ?? 0) - p.staticTextLen;
    const bestGap = (best.renderedTextLen ?? 0) - best.staticTextLen;
    return gap > bestGap ? p : best;
  });
}

function remediationCopy(cms: string): string {
  const generic =
    "AI agents (ChatGPT, Claude, Perplexity) do a single HTTP fetch without running JavaScript. If your content only appears after JS hydration, those agents see an empty shell.";
  switch (cms) {
    case "wix":
      return `${generic}\n\nYour site runs on Wix (classic). Migrate to **Wix Studio** which renders content server-side; this is the single highest-impact change you can make for AI visibility.`;
    case "wordpress":
      return `${generic}\n\nWordPress is server-rendered by default. The most likely cause is a page builder (Elementor, Divi, Beaver Builder) emitting JS-rendered widgets. Switch dynamic widgets to static HTML output mode, or pre-render the affected pages.`;
    case "squarespace":
      return `${generic}\n\nSquarespace usually serves static HTML. The likely cause is Fluid Engine summary blocks (carousels, product summaries) — replace them with heading and text blocks for canonical content.`;
    case "webflow":
      return `${generic}\n\nWebflow exports static HTML by default — this should not normally be a problem. Verify your published-site export mode is enabled.`;
    case "shopify":
      return `${generic}\n\nShopify (Liquid) is server-rendered by default. If you've migrated to a Hydrogen storefront, enable SSR rendering on every route.`;
    case "ghl":
      return `${generic}\n\nGoHighLevel funnel pages are server-rendered; gated member areas need authenticated rendering. Verify your public marketing pages are on the funnel side.`;
    default:
      return `${generic}\n\nThe lowest-effort fix is a pre-rendering service (Prerender.io, DataJelly). The right fix is migrating to an SSR/SSG framework (Next.js, Astro, Nuxt, SvelteKit).`;
  }
}
