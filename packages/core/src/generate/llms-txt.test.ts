import { describe, expect, it } from "vitest";
import { makeCrawlResult, makeGenerateInput, makePage } from "./__fixtures__/make-input.js";
import { llmsTxtGenerator } from "./llms-txt.js";

describe("llms-txt generator", () => {
  it("emits an H1, summary, and one section per group of pages", async () => {
    const input = makeGenerateInput({
      crawl: makeCrawlResult({
        homeUrl: "https://example.com",
        pages: [
          makePage({
            url: "https://example.com/",
            staticHtml: "<!doctype html><html><head><title>Acme Plumbing</title></head></html>",
          }),
          makePage({
            url: "https://example.com/services/drain-cleaning",
            staticHtml: "<!doctype html><html><head><title>Drain Cleaning</title></head></html>",
          }),
          makePage({
            url: "https://example.com/blog/welcome",
            staticHtml: "<!doctype html><html><head><title>Welcome</title></head></html>",
          }),
        ],
      }),
    });
    const asset = await llmsTxtGenerator.generate(input);
    expect(asset.contentType).toBe("text/plain");
    expect(asset.content).toMatch(/^# Acme Plumbing/);
    expect(asset.content).toMatch(/^> Acme Plumbing — plumber serving Austin/m);
    expect(asset.content).toMatch(/^## Main/m);
    expect(asset.content).toMatch(/^## Services/m);
    expect(asset.content).toMatch(/^## Blog & insights/m);
  });

  it("is deterministic for identical input", async () => {
    const a = await llmsTxtGenerator.generate(makeGenerateInput());
    const b = await llmsTxtGenerator.generate(makeGenerateInput());
    expect(a.content).toBe(b.content);
  });
});
