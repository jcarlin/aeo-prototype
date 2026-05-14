import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Handlebars from "handlebars";
import { logger } from "../observability/logger.js";
import type { CmsName } from "../types/crawl.js";
import type { AssetGenerator, GenerateInput, GeneratedAsset } from "./types.js";

function templatesDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  return join(here, "..", "..", "..", "..", "templates", "remediation");
}

function templatePathFor(cms: CmsName): string {
  return join(templatesDir(), `${cms}.md`);
}

function loadTemplate(cms: CmsName): HandlebarsTemplateDelegate {
  const path = templatePathFor(cms);
  try {
    const body = readFileSync(path, "utf-8");
    return Handlebars.compile(body, { noEscape: true });
  } catch (err) {
    logger.warn(
      { cms, err: (err as Error).message },
      "remediation: template missing, using unknown",
    );
    return Handlebars.compile(readFileSync(templatePathFor("unknown"), "utf-8"), {
      noEscape: true,
    });
  }
}

export const remediationGenerator: AssetGenerator = {
  id: "remediation",
  kind: "remediation",
  outputPath: "artifacts/remediation.md",
  async generate(input: GenerateInput): Promise<GeneratedAsset> {
    const cms = input.crawl.cms.name;
    const compiled = loadTemplate(cms);
    const jsOnly = input.crawl.jsOnlyPct >= 30;
    const content = compiled({
      jsOnly,
      jsOnlyPct: input.crawl.jsOnlyPct,
      pagesCrawled: input.crawl.pages.length,
      cms,
      vertical: input.vertical,
      city: input.city,
      domain: input.crawl.domain,
    });
    return {
      content: content.endsWith("\n") ? content : `${content}\n`,
      contentType: "text/markdown",
      metadata: { cms, jsOnlyPct: input.crawl.jsOnlyPct },
    };
  },
};
