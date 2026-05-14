import { describe, expect, it } from "vitest";
import { makeAuditInput, makePage } from "./__fixtures__/make-input.js";
import jsonldCheck from "./jsonld.js";

const homeUrl = "https://example.com/";

function jsonldScript(payload: unknown): string {
  return `<script type="application/ld+json">${JSON.stringify(payload)}</script>`;
}

function homePage(jsonld?: unknown) {
  return makePage({
    url: homeUrl,
    staticHtml: `<!doctype html><html><head>${jsonld ? jsonldScript(jsonld) : ""}</head><body><h1>Home</h1></body></html>`,
  });
}

describe("jsonld check", () => {
  it("fails when the home page has no JSON-LD", async () => {
    const input = makeAuditInput({ homeUrl, pages: [homePage()] });
    const findings = await jsonldCheck.run(input);
    expect(findings[0]?.severity).toBe("fail");
    expect(findings[0]?.message).toMatch(/no JSON-LD/);
  });

  it("warns when JSON-LD is present but lacks vertical-appropriate type", async () => {
    const input = makeAuditInput({
      homeUrl,
      pages: [
        homePage({
          "@context": "https://schema.org",
          "@type": "Organization",
          name: "Acme",
        }),
      ],
    });
    const findings = await jsonldCheck.run(input);
    expect(findings[0]?.severity).toBe("warn");
  });

  it("passes (or info) when LocalBusiness subtype + address + telephone + @graph linkage present", async () => {
    const input = makeAuditInput({
      homeUrl,
      pages: [
        homePage({
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "Plumber",
              "@id": "https://example.com/#org",
              name: "Acme",
              address: { "@type": "PostalAddress", streetAddress: "1 Main" },
              telephone: "+1-512-555-1234",
            },
            { "@type": "WebSite", "@id": "https://example.com/#site" },
          ],
        }),
      ],
    });
    const findings = await jsonldCheck.run(input);
    expect(["pass", "info"]).toContain(findings[0]?.severity);
  });

  it("warns when the home page wasn't crawled", async () => {
    const input = makeAuditInput({ homeUrl, pages: [] });
    const findings = await jsonldCheck.run(input);
    expect(findings[0]?.severity).toBe("warn");
    expect(findings[0]?.message).toMatch(/Home page was not crawled/);
  });
});
