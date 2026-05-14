import type { AuditCheck } from "../types.js";
import jsRenderCheck from "./js-render.js";
import jsonldCheck from "./jsonld.js";
import llmsTxtCheck from "./llms-txt.js";
import robotsAiCheck from "./robots-ai.js";
import semanticHtmlCheck from "./semantic-html.js";
import tokenBudgetCheck from "./token-budget.js";

/**
 * The v1 audit registry. Order matters only for report rendering. Per AGENTS.md
 * §8: robots-ai (10) + llms-txt (10) + jsonld (15) + semantic-html (15) +
 * token-budget (15) + js-render (35) = 100 points.
 */
export const V1_CHECKS: readonly AuditCheck[] = [
  robotsAiCheck,
  llmsTxtCheck,
  jsonldCheck,
  semanticHtmlCheck,
  tokenBudgetCheck,
  jsRenderCheck,
];
