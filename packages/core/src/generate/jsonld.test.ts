import { describe, expect, it } from "vitest";
import { makeCrawlResult, makeGenerateInput, makePage } from "./__fixtures__/make-input.js";
import { jsonldGenerator } from "./jsonld.js";

describe("jsonld generator", () => {
  it("emits a parseable JSON-LD artifact populated from crawl signals", async () => {
    const input = makeGenerateInput({
      crawl: makeCrawlResult({
        homeUrl: "https://example.com",
        pages: [
          makePage({
            url: "https://example.com/",
            staticHtml: `<!doctype html><html><head>
              <title>Acme Plumbing — Austin, TX</title>
              <meta property="og:site_name" content="Acme Plumbing" />
            </head>
            <body>Call us at (512) 555-1234. We serve Austin.</body>
            </html>`,
          }),
        ],
      }),
    });
    const asset = await jsonldGenerator.generate(input);
    expect(asset.contentType).toBe("application/ld+json");
    const parsed = JSON.parse(asset.content);
    expect(parsed).toBeTruthy();
    expect(asset.metadata?.["businessName"]).toBe("Acme Plumbing");
  });

  it("is deterministic when called twice with the same input", async () => {
    const a = await jsonldGenerator.generate(makeGenerateInput());
    const b = await jsonldGenerator.generate(makeGenerateInput());
    expect(a.content).toBe(b.content);
  });
});
