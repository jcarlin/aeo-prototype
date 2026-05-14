import * as cheerio from "cheerio";
import type { AuditFinding } from "../../types/audit.js";
import type { CrawledPage } from "../../types/crawl.js";
import type { Vertical } from "../../types/scan.js";
import type { AuditCheck, AuditInput } from "../types.js";

const CHECK_ID = "jsonld";
const WEIGHT = 15;

interface BlockSummary {
  readonly url: string;
  readonly types: readonly string[];
  readonly parseError?: string;
  readonly hasGraph: boolean;
  readonly idUris: readonly string[];
  readonly hasAddress: boolean;
  readonly hasTelephone: boolean;
}

const VERTICAL_EXPECTED: Readonly<Record<Vertical, readonly string[]>> = {
  plumber: ["Plumber", "LocalBusiness"],
  dentist: ["Dentist", "MedicalClinic", "LocalBusiness"],
  lawyer: ["LegalService", "Attorney", "LocalBusiness"],
  contractor: ["GeneralContractor", "HomeAndConstructionBusiness", "LocalBusiness"],
  restaurant: ["Restaurant", "FoodEstablishment", "LocalBusiness"],
  other: ["LocalBusiness", "Organization"],
};

const jsonldCheck: AuditCheck = {
  id: CHECK_ID,
  name: "JSON-LD structured data",
  weight: WEIGHT,
  async run(input: AuditInput): Promise<readonly AuditFinding[]> {
    const { pages, homeUrl } = input.crawl;
    const home = findHomePage(pages, homeUrl);
    if (!home) {
      return [
        singleFinding(
          "warn",
          7,
          "Home page was not crawled — JSON-LD presence cannot be evaluated.",
          {},
        ),
      ];
    }

    const homeSummary = summarizeJsonld(home);
    const expectedTypes = VERTICAL_EXPECTED[input.vertical] ?? VERTICAL_EXPECTED.other;
    const hasVerticalType = homeSummary.types.some((t) => expectedTypes.includes(t));
    const hasWebSite = homeSummary.types.includes("WebSite");
    const hasGraphLinkage = homeSummary.hasGraph && homeSummary.idUris.length >= 2;

    if (homeSummary.types.length === 0) {
      return [
        singleFinding(
          "fail",
          3,
          "The home page contains no JSON-LD structured data. AI agents cannot extract structured facts about your business (name, address, hours, services) without it.",
          { home: homeSummary, expectedTypes },
          'Paste the generated `artifacts/schema.jsonld` into a `<script type="application/ld+json">` tag in the `<head>` of your home page.',
        ),
      ];
    }

    if (!hasVerticalType) {
      return [
        singleFinding(
          "warn",
          7,
          `Home page has JSON-LD but no vertical-appropriate LocalBusiness subtype (expected one of ${expectedTypes.join(", ")}). AI agents may classify your business incorrectly.`,
          { home: homeSummary, expectedTypes },
          "Use the generated `artifacts/schema.jsonld` which includes the right LocalBusiness subtype for your vertical.",
        ),
      ];
    }

    if (!homeSummary.hasAddress || !homeSummary.hasTelephone) {
      return [
        singleFinding(
          "warn",
          10,
          "LocalBusiness JSON-LD is missing required properties (address and/or telephone). AI agents will not be able to surface basic business contact info.",
          { home: homeSummary },
          "Use the generated schema.jsonld; it populates address and telephone from the contact page.",
        ),
      ];
    }

    if (!hasGraphLinkage) {
      return [
        singleFinding(
          "info",
          13,
          "Required types and properties present, but entities are not linked via `@graph` with consistent `@id` URIs. AI agents see fragments instead of one entity graph.",
          { home: homeSummary, hasWebSite },
          "Use the generated schema.jsonld which wires Organization, WebSite, and Service via `@id` references.",
        ),
      ];
    }

    return [
      singleFinding(
        "pass",
        WEIGHT,
        `Full JSON-LD coverage on home page with @graph linkage (${homeSummary.types.length} types, ${homeSummary.idUris.length} @id URIs).`,
        { home: homeSummary },
      ),
    ];

    function singleFinding(
      severity: AuditFinding["severity"],
      pointsEarned: number,
      message: string,
      evidence: Record<string, unknown>,
      remediation?: string,
    ): AuditFinding {
      return {
        checkId: CHECK_ID,
        severity,
        pointsEarned,
        pointsPossible: WEIGHT,
        message,
        evidence,
        pageUrl: home?.url ?? homeUrl,
        ...(remediation ? { remediation } : {}),
      };
    }
  },
};

export default jsonldCheck;

function findHomePage(pages: readonly CrawledPage[], homeUrl: string): CrawledPage | null {
  const normalized = homeUrl.replace(/\/$/, "");
  return (
    pages.find((p) => p.url.replace(/\/$/, "") === normalized) ??
    pages.find((p) => p.url === homeUrl) ??
    null
  );
}

export function summarizeJsonld(page: CrawledPage): BlockSummary {
  const html = page.renderedHtml ?? page.staticHtml;
  const $ = cheerio.load(html);
  const types = new Set<string>();
  const idUris: string[] = [];
  let hasGraph = false;
  let hasAddress = false;
  let hasTelephone = false;
  let parseError: string | undefined;

  $('script[type="application/ld+json"]').each((_, el) => {
    const text = $(el).contents().text();
    if (!text.trim()) return;
    try {
      const parsed: unknown = JSON.parse(text);
      collect(parsed);
    } catch (err) {
      parseError = (err as Error).message;
    }
  });

  function collect(node: unknown): void {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      node.forEach(collect);
      return;
    }
    const obj = node as Record<string, unknown>;
    const graph = obj["@graph"];
    if (Array.isArray(graph)) {
      hasGraph = true;
      graph.forEach(collect);
    }
    const t = obj["@type"];
    if (typeof t === "string") types.add(t);
    if (Array.isArray(t)) {
      for (const v of t) if (typeof v === "string") types.add(v);
    }
    if (typeof obj["@id"] === "string") idUris.push(obj["@id"] as string);
    if (obj["address"]) hasAddress = true;
    if (obj["telephone"]) hasTelephone = true;
    for (const v of Object.values(obj)) {
      if (typeof v === "object" && v !== null) collect(v);
    }
  }

  const result: BlockSummary = {
    url: page.url,
    types: [...types],
    hasGraph,
    idUris,
    hasAddress,
    hasTelephone,
    ...(parseError ? { parseError } : {}),
  };
  return result;
}
