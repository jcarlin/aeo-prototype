import { describe, expect, it } from "vitest";
import { AuditError } from "../errors.js";
import { makeAuditInput } from "./checks/__fixtures__/make-input.js";
import { runAudit } from "./runner.js";
import type { AuditCheck } from "./types.js";

const passingCheck: AuditCheck = {
  id: "always-pass",
  name: "always pass",
  weight: 10,
  async run() {
    return [
      {
        checkId: "always-pass",
        severity: "pass",
        pointsEarned: 10,
        pointsPossible: 10,
        message: "ok",
      },
    ];
  },
};

const partialCheck: AuditCheck = {
  id: "partial",
  name: "partial",
  weight: 10,
  async run() {
    return [
      {
        checkId: "partial",
        severity: "warn",
        pointsEarned: 6,
        pointsPossible: 10,
        message: "ok",
      },
    ];
  },
};

const throwingCheck: AuditCheck = {
  id: "blows-up",
  name: "blows up",
  weight: 10,
  async run() {
    throw new Error("kaboom");
  },
};

describe("runAudit", () => {
  it("sums earned points across checks and clamps the score to 0–100", async () => {
    const result = await runAudit([passingCheck, partialCheck], makeAuditInput());
    expect(result.pointsEarned).toBe(16);
    expect(result.pointsPossible).toBe(20);
    expect(result.score).toBe(80);
    expect(result.findings).toHaveLength(2);
    expect(Object.keys(result.byCheck)).toEqual(["always-pass", "partial"]);
  });

  it("caps a check's earned points at its weight", async () => {
    const overEarning: AuditCheck = {
      id: "over",
      name: "over",
      weight: 5,
      async run() {
        return [
          {
            checkId: "over",
            severity: "pass",
            pointsEarned: 50,
            pointsPossible: 5,
            message: "x",
          },
        ];
      },
    };
    const result = await runAudit([overEarning], makeAuditInput());
    expect(result.pointsEarned).toBe(5);
    expect(result.score).toBe(100);
  });

  it("wraps a thrown check in an AuditError", async () => {
    await expect(runAudit([throwingCheck], makeAuditInput())).rejects.toBeInstanceOf(AuditError);
  });
});
