import * as cheerio from "cheerio";
import type { AuditFinding } from "../../types/audit.js";
import type { CrawledPage } from "../../types/crawl.js";
import type { AuditCheck, AuditInput } from "../types.js";

const CHECK_ID = "semantic-html";
const WEIGHT = 15;

interface PageReport {
  readonly url: string;
  readonly h1Count: number;
  readonly headingSkips: number;
  readonly landmarkCount: number;
  readonly imgsMissingAlt: number;
  readonly hasCanonical: boolean;
  readonly titleLen: number;
  readonly metaDescLen: number;
  readonly hasOgTitle: boolean;
  readonly hasOgDescription: boolean;
  readonly hasViewport: boolean;
  readonly violations: readonly string[];
  readonly fatal: boolean;
}

const semanticHtmlCheck: AuditCheck = {
  id: CHECK_ID,
  name: "Semantic HTML and metadata",
  weight: WEIGHT,
  async run(input: AuditInput): Promise<readonly AuditFinding[]> {
    const reports = input.crawl.pages.map(analyzePage);
    if (reports.length === 0) {
      return [
        {
          checkId: CHECK_ID,
          severity: "warn",
          pointsEarned: 8,
          pointsPossible: WEIGHT,
          message: "No pages were crawled — semantic HTML cannot be evaluated.",
        },
      ];
    }
    const fatalCount = reports.filter((r) => r.fatal).length;
    const cleanCount = reports.filter((r) => r.violations.length === 0).length;
    const cleanPct = (cleanCount / reports.length) * 100;
    const totalViolations = reports.reduce((acc, r) => acc + r.violations.length, 0);

    let severity: AuditFinding["severity"];
    let pointsEarned: number;
    if (fatalCount / reports.length >= 0.3) {
      severity = "fail";
      pointsEarned = 3;
    } else if (cleanPct >= 80) {
      severity = "pass";
      pointsEarned = WEIGHT;
    } else if (cleanPct >= 50) {
      severity = "warn";
      pointsEarned = 9;
    } else {
      severity = "fail";
      pointsEarned = 5;
    }

    return [
      {
        checkId: CHECK_ID,
        severity,
        pointsEarned,
        pointsPossible: WEIGHT,
        message:
          severity === "pass"
            ? `${cleanCount}/${reports.length} pages have clean semantic HTML + metadata.`
            : `${reports.length - cleanCount}/${reports.length} pages have semantic-HTML or metadata issues (${totalViolations} violations total, ${fatalCount} pages with fatal issues).`,
        remediation: severity === "pass" ? undefined : buildRemediation(reports),
        evidence: {
          totalPages: reports.length,
          cleanCount,
          fatalCount,
          totalViolations,
          perPage: reports.map((r) => ({ url: r.url, violations: r.violations })).slice(0, 25),
        },
      },
    ];
  },
};

export default semanticHtmlCheck;

type CheerioRoot = ReturnType<typeof cheerio.load>;

interface HeadingReport {
  readonly h1Count: number;
  readonly headingSkips: number;
  readonly violations: readonly string[];
}

function checkHeadings($: CheerioRoot): HeadingReport {
  const violations: string[] = [];
  const h1Count = $("h1").length;
  if (h1Count === 0) violations.push("missing <h1>");
  if (h1Count > 1) violations.push(`${h1Count} <h1> elements (should be 1)`);

  const headings = $("h1,h2,h3,h4,h5,h6").toArray();
  let prevLevel = 0;
  let skips = 0;
  for (const h of headings) {
    const tagName = (h as { tagName?: string }).tagName ?? "";
    const level = Number.parseInt(tagName[1] ?? "0", 10);
    if (prevLevel > 0 && level > prevLevel + 1) skips++;
    prevLevel = level;
  }
  if (skips > 0) violations.push(`${skips} skipped heading level(s)`);
  return { h1Count, headingSkips: skips, violations };
}

interface StructureReport {
  readonly landmarkCount: number;
  readonly imgsMissingAlt: number;
  readonly hasCanonical: boolean;
  readonly violations: readonly string[];
}

function checkStructure($: CheerioRoot): StructureReport {
  const violations: string[] = [];
  const landmarkCount = ["header", "nav", "main", "article", "footer"].filter(
    (sel) => $(sel).length > 0,
  ).length;
  if (landmarkCount < 3) {
    violations.push(`only ${landmarkCount} landmark element(s) (need ≥ 3)`);
  }
  const imgsMissingAlt = $("img:not([alt])").length;
  if (imgsMissingAlt > 0) violations.push(`${imgsMissingAlt} <img> without alt`);
  const hasCanonical = $("link[rel=canonical]").attr("href") !== undefined;
  if (!hasCanonical) violations.push("no <link rel=canonical>");
  return { landmarkCount, imgsMissingAlt, hasCanonical, violations };
}

interface MetaReport {
  readonly titleLen: number;
  readonly metaDescLen: number;
  readonly hasOgTitle: boolean;
  readonly hasOgDescription: boolean;
  readonly hasViewport: boolean;
  readonly violations: readonly string[];
}

function checkMeta($: CheerioRoot): MetaReport {
  const violations: string[] = [];
  const titleText = $("title").first().text().trim();
  if (titleText.length === 0) {
    violations.push("missing <title>");
  } else if (titleText.length < 10 || titleText.length > 60) {
    violations.push(`<title> length ${titleText.length} (target 10–60)`);
  }
  const metaDesc = $('meta[name="description"]').attr("content")?.trim() ?? "";
  if (metaDesc.length === 0) {
    violations.push("missing <meta name=description>");
  } else if (metaDesc.length < 50 || metaDesc.length > 160) {
    violations.push(`<meta description> length ${metaDesc.length} (target 50–160)`);
  }
  const hasOgTitle = $('meta[property="og:title"]').length > 0;
  const hasOgDescription = $('meta[property="og:description"]').length > 0;
  if (!hasOgTitle) violations.push("missing og:title");
  if (!hasOgDescription) violations.push("missing og:description");
  const hasViewport = $('meta[name="viewport"]').length > 0;
  if (!hasViewport) violations.push("missing <meta name=viewport>");
  return {
    titleLen: titleText.length,
    metaDescLen: metaDesc.length,
    hasOgTitle,
    hasOgDescription,
    hasViewport,
    violations,
  };
}

function analyzePage(page: CrawledPage): PageReport {
  const html = page.renderedHtml ?? page.staticHtml;
  const $ = cheerio.load(html);
  const headings = checkHeadings($);
  const structure = checkStructure($);
  const meta = checkMeta($);
  const violations = [...headings.violations, ...structure.violations, ...meta.violations];
  const fatal =
    headings.h1Count === 0 ||
    !structure.hasCanonical ||
    meta.titleLen === 0 ||
    meta.metaDescLen === 0;
  return {
    url: page.url,
    h1Count: headings.h1Count,
    headingSkips: headings.headingSkips,
    landmarkCount: structure.landmarkCount,
    imgsMissingAlt: structure.imgsMissingAlt,
    hasCanonical: structure.hasCanonical,
    titleLen: meta.titleLen,
    metaDescLen: meta.metaDescLen,
    hasOgTitle: meta.hasOgTitle,
    hasOgDescription: meta.hasOgDescription,
    hasViewport: meta.hasViewport,
    violations,
    fatal,
  };
}

function buildRemediation(reports: readonly PageReport[]): string {
  const counts = new Map<string, number>();
  for (const r of reports) {
    for (const v of r.violations) {
      const stem = v.replace(/\d+/g, "N");
      counts.set(stem, (counts.get(stem) ?? 0) + 1);
    }
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  return [
    "Top semantic-HTML/metadata issues (count of pages affected):",
    ...top.map(([msg, n]) => `- ${msg} — ${n} page(s)`),
    "",
    "Common fixes: ensure each page has exactly one <h1>; include a <link rel=canonical>; fill in <title>, <meta name=description>, og:title, og:description.",
  ].join("\n");
}
