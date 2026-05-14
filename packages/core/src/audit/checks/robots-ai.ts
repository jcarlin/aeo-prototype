import robotsParserModule from "robots-parser";
import { AI_BOTS, botsInCategory } from "../../ai-bots/registry.js";
import type { AuditFinding } from "../../types/audit.js";
import type { AuditCheck, AuditInput } from "../types.js";

type RobotsParserFn = (
  url: string,
  body: string,
) => { isAllowed(url: string, ua?: string): boolean | undefined };
const _mod = robotsParserModule as unknown as RobotsParserFn & { default?: RobotsParserFn };
const robotsParser: RobotsParserFn = _mod.default ?? _mod;

const CHECK_ID = "robots-ai";
const WEIGHT = 10;

const robotsAiCheck: AuditCheck = {
  id: CHECK_ID,
  name: "AI crawler robots.txt analysis",
  weight: WEIGHT,
  async run(input: AuditInput): Promise<readonly AuditFinding[]> {
    const { robotsTxt, homeUrl } = input.crawl;
    if (!robotsTxt) {
      return [
        {
          checkId: CHECK_ID,
          severity: "warn",
          pointsEarned: 6,
          pointsPossible: WEIGHT,
          message:
            "No robots.txt found at the site root. AI search bots can crawl by default, but the absence prevents you from explicitly opting in or out of training crawlers.",
          remediation:
            "Drop the generated `artifacts/robots.txt` at the domain root. It allows AI search bots (OAI-SearchBot, Claude-SearchBot, PerplexityBot, Googlebot) and explicitly blocks training crawlers.",
          evidence: { robotsTxtPath: "/robots.txt", status: "missing" },
        },
      ];
    }

    const parser = robotsParser(`${homeUrl.replace(/\/$/, "")}/robots.txt`, robotsTxt);
    const home = homeUrl.endsWith("/") ? homeUrl : `${homeUrl}/`;

    const searchBots = botsInCategory("search").map((b) => b.ua);
    const userFetchers = botsInCategory("user-fetcher").map((b) => b.ua);

    const blockedSearch = searchBots.filter((ua) => parser.isAllowed(home, ua) === false);
    const blockedFetchers = userFetchers.filter((ua) => parser.isAllowed(home, ua) === false);
    const optOutPresent = AI_BOTS.filter((b) => b.category === "opt-out-token")
      .map((b) => b.ua)
      .filter((ua) => robotsTxt.toLowerCase().includes(ua.toLowerCase()));

    const googlebotBlocked = blockedSearch.includes("Googlebot");

    // Severity ladder per AEO-RUBRIC.md §1
    if (googlebotBlocked) {
      return [
        {
          checkId: CHECK_ID,
          severity: "fail",
          pointsEarned: 2,
          pointsPossible: WEIGHT,
          message:
            "Googlebot is disallowed from `/`. This removes your site from Google search AND from Google AI Overviews. There is no separate opt-out for AI Overviews — they consume the Googlebot crawl.",
          remediation:
            "Remove the `Disallow: /` directive for Googlebot. Use Google-Extended to opt out of Gemini training while remaining indexable for search.",
          evidence: {
            blockedSearchBots: blockedSearch,
            blockedFetchers,
            optOutTokens: optOutPresent,
            criticalIssue: "googlebot-blocked",
          },
        },
      ];
    }

    if (blockedSearch.length > 0) {
      return [
        {
          checkId: CHECK_ID,
          severity: "fail",
          pointsEarned: 3,
          pointsPossible: WEIGHT,
          message:
            blockedSearch.length === 1
              ? `${blockedSearch[0]} is explicitly disallowed in robots.txt. The corresponding AI search will not be able to cite this site.`
              : `${blockedSearch.length} AI search bots are blocked in robots.txt: ${blockedSearch.join(", ")}. Citations from these tools are not possible.`,
          remediation:
            "Replace the disallow rules with the generated `artifacts/robots.txt`, which allows all major AI search bots.",
          evidence: {
            blockedSearchBots: blockedSearch,
            blockedFetchers,
            optOutTokens: optOutPresent,
          },
        },
      ];
    }

    if (blockedFetchers.length > 0) {
      return [
        {
          checkId: CHECK_ID,
          severity: "warn",
          pointsEarned: 6,
          pointsPossible: WEIGHT,
          message: `User-initiated AI fetchers are blocked: ${blockedFetchers.join(", ")}. Note that some of these bots ignore robots.txt; blocking is rarely effective.`,
          remediation:
            "Allow user-fetcher bots. They only crawl on direct user request, which is the highest-intent visit you can get.",
          evidence: { blockedFetchers, optOutTokens: optOutPresent },
        },
      ];
    }

    const isPass = optOutPresent.length >= 1;
    return [
      {
        checkId: CHECK_ID,
        severity: isPass ? "pass" : "info",
        pointsEarned: WEIGHT,
        pointsPossible: WEIGHT,
        message: isPass
          ? "All AI search bots are allowed, and training opt-out signals are explicit."
          : "All AI search bots are allowed. Training opt-out (Google-Extended, Applebot-Extended) is not explicit — consider adding it if you want training-data control.",
        evidence: { optOutTokens: optOutPresent, robotsTxtBytes: robotsTxt.length },
      },
    ];
  },
};

export default robotsAiCheck;
