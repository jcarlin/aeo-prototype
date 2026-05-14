import { Readability } from "@mozilla/readability";
import { getEncoding } from "js-tiktoken";
import { JSDOM } from "jsdom";
import type { AuditFinding } from "../../types/audit.js";
import type { CrawledPage } from "../../types/crawl.js";
import type { AuditCheck, AuditInput } from "../types.js";

const CHECK_ID = "token-budget";
const WEIGHT = 15;

const TOO_LARGE = 8000;
const TOO_SMALL = 200;

interface PageTokens {
  readonly url: string;
  readonly tokens: number;
  readonly violation: "too-large" | "too-small" | "ok";
}

const tokenBudgetCheck: AuditCheck = {
  id: CHECK_ID,
  name: "Per-page token budget",
  weight: WEIGHT,
  async run(input: AuditInput): Promise<readonly AuditFinding[]> {
    if (input.crawl.pages.length === 0) {
      return [
        {
          checkId: CHECK_ID,
          severity: "warn",
          pointsEarned: 8,
          pointsPossible: WEIGHT,
          message: "No pages were crawled — token budget cannot be evaluated.",
        },
      ];
    }
    const enc = getEncoding("o200k_base");
    const perPage: PageTokens[] = input.crawl.pages.map((p) => {
      const tokens = tokenizePage(p, enc);
      const violation = tokens > TOO_LARGE ? "too-large" : tokens < TOO_SMALL ? "too-small" : "ok";
      return { url: p.url, tokens, violation };
    });

    const tooLarge = perPage.filter((p) => p.violation === "too-large");
    const tooSmall = perPage.filter((p) => p.violation === "too-small");
    const violations = tooLarge.length + tooSmall.length;
    const violationPct = (violations / perPage.length) * 100;

    let severity: AuditFinding["severity"];
    let pointsEarned: number;
    if (violationPct === 0) {
      severity = "pass";
      pointsEarned = WEIGHT;
    } else if (violationPct < 20) {
      severity = "info";
      pointsEarned = 13;
    } else if (violationPct < 50) {
      severity = "warn";
      pointsEarned = 9;
    } else {
      severity = "fail";
      pointsEarned = 4;
    }

    return [
      {
        checkId: CHECK_ID,
        severity,
        pointsEarned,
        pointsPossible: WEIGHT,
        message:
          severity === "pass"
            ? `All ${perPage.length} pages fit within agent context windows (200–8000 tokens of main content).`
            : `${violations}/${perPage.length} pages have token-budget violations: ${tooLarge.length} too-large (>${TOO_LARGE} tokens), ${tooSmall.length} too-thin (<${TOO_SMALL} tokens).`,
        remediation: severity === "pass" ? undefined : remediationCopy(tooLarge, tooSmall),
        evidence: {
          totalPages: perPage.length,
          tooLargeCount: tooLarge.length,
          tooSmallCount: tooSmall.length,
          tooLargeSamples: tooLarge.slice(0, 5),
          tooSmallSamples: tooSmall.slice(0, 5),
        },
      },
    ];
  },
};

export default tokenBudgetCheck;

function tokenizePage(page: CrawledPage, enc: ReturnType<typeof getEncoding>): number {
  const html = page.renderedHtml ?? page.staticHtml;
  try {
    const dom = new JSDOM(html, { url: page.url });
    const reader = new Readability(dom.window.document);
    const article = reader.parse();
    const text = article?.textContent ?? dom.window.document.body?.textContent ?? "";
    return enc.encode(text.trim()).length;
  } catch {
    return 0;
  }
}

function remediationCopy(tooLarge: readonly PageTokens[], tooSmall: readonly PageTokens[]): string {
  const parts: string[] = [];
  if (tooLarge.length > 0) {
    parts.push(
      `Pages over ${TOO_LARGE} tokens get truncated mid-content by AI agents. Split long pages into focused sub-pages or move reference content into a separate FAQ/docs section.`,
    );
  }
  if (tooSmall.length > 0) {
    parts.push(
      `Pages under ${TOO_SMALL} tokens are too thin to cite. Add substantive content — services offered, common questions, what makes you different — so AI agents have something to quote.`,
    );
  }
  return parts.join("\n\n");
}
