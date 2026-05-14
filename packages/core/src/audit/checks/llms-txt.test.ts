import { describe, expect, it } from "vitest";
import { parseLlmsTxt } from "./llms-txt.js";

describe("parseLlmsTxt", () => {
  it("validates a well-formed llms.txt", () => {
    const body = `# Acme Plumbing

> Family-owned plumbers in Austin, TX.

## Services

- [Drain Cleaning](https://example.com/drain): Hydro-jetting and snaking.
- [Water Heater](https://example.com/heater): Repair and install.

## Contact

- [Contact](https://example.com/contact): Schedule a visit.
`;
    const spec = parseLlmsTxt(body);
    expect(spec.valid).toBe(true);
    expect(spec.hasH1).toBe(true);
    expect(spec.hasOptionalSummary).toBe(true);
    expect(spec.h2Count).toBe(2);
    expect(spec.urlCount).toBe(3);
  });

  it("flags missing H1", () => {
    const body = "## Section\n\n- [Link](https://x.example): note.\n";
    const spec = parseLlmsTxt(body);
    expect(spec.valid).toBe(false);
    expect(spec.hasH1).toBe(false);
    expect(spec.issues.join(" ")).toMatch(/missing H1/);
  });

  it("flags multiple H1s", () => {
    const body = "# A\n\n# B\n";
    const spec = parseLlmsTxt(body);
    expect(spec.valid).toBe(false);
    expect(spec.issues.join(" ")).toMatch(/multiple H1/);
  });
});
