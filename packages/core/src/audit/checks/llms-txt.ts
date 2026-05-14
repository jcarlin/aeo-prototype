import { staticFetch } from "../../crawl/static.js";
import type { AuditFinding } from "../../types/audit.js";
import type { AuditCheck, AuditInput } from "../types.js";

const CHECK_ID = "llms-txt";
const WEIGHT = 10;

interface LlmsTxtSpec {
  readonly valid: boolean;
  readonly hasH1: boolean;
  readonly hasOptionalSummary: boolean;
  readonly h2Count: number;
  readonly urlCount: number;
  readonly issues: readonly string[];
}

export function parseLlmsTxt(body: string): LlmsTxtSpec {
  const lines = body.split(/\r?\n/);
  const issues: string[] = [];
  let h1Line = -1;
  let hasOptionalSummary = false;
  let h2Count = 0;
  let urlCount = 0;
  let sawNonH1Before = false;
  let blockquoteFound = false;

  for (let i = 0; i < lines.length; i++) {
    const line = (lines[i] ?? "").trimEnd();
    if (line.startsWith("# ")) {
      if (h1Line >= 0) issues.push(`multiple H1 lines (second at line ${i + 1})`);
      else h1Line = i;
      if (sawNonH1Before && h1Line === i) issues.push("H1 is not the first non-blank line");
    } else if (line.startsWith("## ")) {
      h2Count++;
    } else if (line.startsWith("> ") && !blockquoteFound) {
      blockquoteFound = true;
      hasOptionalSummary = true;
    } else if (/^\s*-\s+\[/.test(line)) {
      urlCount++;
    }
    if (line.length > 0 && !line.startsWith("# ")) sawNonH1Before = true;
  }
  if (h1Line < 0) issues.push("missing H1");
  return {
    valid: issues.length === 0,
    hasH1: h1Line >= 0,
    hasOptionalSummary,
    h2Count,
    urlCount,
    issues,
  };
}

const llmsTxtCheck: AuditCheck = {
  id: CHECK_ID,
  name: "/llms.txt index presence and validity",
  weight: WEIGHT,
  async run(input: AuditInput): Promise<readonly AuditFinding[]> {
    const root = new URL(input.crawl.homeUrl).origin;
    const url = `${root}/llms.txt`;
    let body: string | null = null;
    let status = 0;
    try {
      const res = await staticFetch(url, { timeoutMs: 5_000 });
      status = res.status;
      if (status >= 200 && status < 300 && res.body.length > 0) {
        body = res.body;
      }
    } catch {
      // ignore — missing is the common case
    }

    if (!body) {
      return [
        {
          checkId: CHECK_ID,
          severity: "warn",
          pointsEarned: 4,
          pointsPossible: WEIGHT,
          message:
            "No `/llms.txt` was found. While not a ratified spec, llms.txt is fetched by IDE-class AI agents (Cursor, Continue, Aider) and gives them a curated, structured index of your site.",
          remediation:
            "Drop the generated `artifacts/llms.txt` at the domain root. It uses the llmstxt.org spec: H1 title, optional summary, H2 sections, and Markdown link lists.",
          evidence: { url, status },
        },
      ];
    }

    const spec = parseLlmsTxt(body);
    if (spec.valid && spec.h2Count > 0) {
      return [
        {
          checkId: CHECK_ID,
          severity: "pass",
          pointsEarned: WEIGHT,
          pointsPossible: WEIGHT,
          message: `Valid /llms.txt with ${spec.h2Count} section(s) and ${spec.urlCount} indexed URL(s).`,
          evidence: { url, status, ...spec },
        },
      ];
    }
    return [
      {
        checkId: CHECK_ID,
        severity: spec.hasH1 ? "warn" : "fail",
        pointsEarned: spec.hasH1 ? 5 : 2,
        pointsPossible: WEIGHT,
        message: `llms.txt present but invalid: ${spec.issues.join("; ") || "structure is malformed"}.`,
        remediation:
          "Use the generated `artifacts/llms.txt` as a starting point. Required: a single `# Title`, then optional `> summary`, then `## Section` headers with Markdown link lists.",
        evidence: { url, status, ...spec },
      },
    ];
  },
};

export default llmsTxtCheck;
