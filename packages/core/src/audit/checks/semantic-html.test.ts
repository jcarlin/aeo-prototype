import { describe, expect, it } from "vitest";
import { makeAuditInput, makePage } from "./__fixtures__/make-input.js";
import semanticHtmlCheck from "./semantic-html.js";

const CLEAN_PAGE_HTML = `<!doctype html>
<html lang="en">
<head>
<title>Acme Plumbing — Austin</title>
<meta name="description" content="Acme is a family-owned plumbing company serving Austin, TX since 1995." />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta property="og:title" content="Acme Plumbing" />
<meta property="og:description" content="Family-owned plumbers in Austin." />
<link rel="canonical" href="https://example.com/" />
</head>
<body>
<header><nav>nav</nav></header>
<main><h1>Acme Plumbing</h1><p>Body content.</p></main>
<footer>footer</footer>
</body></html>`;

const FATAL_PAGE_HTML =
  "<!doctype html><html><body><div>no headings, no head metadata</div></body></html>";

describe("semantic-html check", () => {
  it("passes when ≥ 80% of pages have clean semantic HTML", async () => {
    const findings = await semanticHtmlCheck.run(
      makeAuditInput({
        pages: [
          makePage({ staticHtml: CLEAN_PAGE_HTML }),
          makePage({ url: "https://example.com/x", staticHtml: CLEAN_PAGE_HTML }),
        ],
      }),
    );
    expect(findings[0]?.severity).toBe("pass");
  });

  it("fails when ≥ 30% of pages are fatally broken", async () => {
    const findings = await semanticHtmlCheck.run(
      makeAuditInput({
        pages: [
          makePage({ staticHtml: FATAL_PAGE_HTML }),
          makePage({ url: "https://example.com/x", staticHtml: FATAL_PAGE_HTML }),
        ],
      }),
    );
    expect(findings[0]?.severity).toBe("fail");
  });

  it("warns when no pages were crawled", async () => {
    const findings = await semanticHtmlCheck.run(makeAuditInput({ pages: [] }));
    expect(findings[0]?.severity).toBe("warn");
  });
});
