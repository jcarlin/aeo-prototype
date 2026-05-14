import { describe, expect, it } from "vitest";
import { makeAuditInput, makePage } from "./__fixtures__/make-input.js";
import tokenBudgetCheck from "./token-budget.js";

function pageWithText(url: string, words: number): ReturnType<typeof makePage> {
  const body = Array.from({ length: words }, (_, i) => `word${i}`).join(" ");
  return makePage({
    url,
    staticHtml: `<!doctype html><html><body><main>${body}</main></body></html>`,
  });
}

describe("token-budget check", () => {
  it("warns when no pages were crawled", async () => {
    const findings = await tokenBudgetCheck.run(makeAuditInput({ pages: [] }));
    expect(findings[0]?.severity).toBe("warn");
  });

  it("passes when every page fits the 200–8000 token band", async () => {
    const findings = await tokenBudgetCheck.run(
      makeAuditInput({
        pages: [
          pageWithText("https://example.com/a", 500),
          pageWithText("https://example.com/b", 600),
        ],
      }),
    );
    expect(findings[0]?.severity).toBe("pass");
  });

  it("flags too-thin pages", async () => {
    const findings = await tokenBudgetCheck.run(
      makeAuditInput({
        pages: [pageWithText("https://example.com/a", 5), pageWithText("https://example.com/b", 5)],
      }),
    );
    expect(["warn", "fail", "info"]).toContain(findings[0]?.severity);
  });
});
