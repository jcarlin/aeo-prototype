import { describe, expect, it } from "vitest";
import { makeAuditInput, makePage } from "./__fixtures__/make-input.js";
import jsRenderCheck from "./js-render.js";

const homeUrl = "https://example.com/";

describe("js-render check", () => {
  it("warns when no pages were crawled", async () => {
    const findings = await jsRenderCheck.run(makeAuditInput({ homeUrl, pages: [] }));
    expect(findings[0]?.severity).toBe("warn");
  });

  it("passes when no page is JS-only", async () => {
    const findings = await jsRenderCheck.run(
      makeAuditInput({
        homeUrl,
        jsOnlyPct: 0,
        pages: [
          makePage({ url: homeUrl, jsOnly: false }),
          makePage({ url: "https://example.com/about", jsOnly: false }),
        ],
      }),
    );
    expect(findings[0]?.severity).toBe("pass");
  });

  it("fails when the home page is JS-only", async () => {
    const findings = await jsRenderCheck.run(
      makeAuditInput({
        homeUrl,
        jsOnlyPct: 100,
        pages: [
          makePage({
            url: homeUrl,
            jsOnly: true,
            mode: "js-only",
            staticTextLen: 100,
            renderedTextLen: 5000,
          }),
        ],
      }),
    );
    expect(findings[0]?.severity).toBe("fail");
    expect(findings[0]?.message).toMatch(/invisible to AI agents/);
  });
});
