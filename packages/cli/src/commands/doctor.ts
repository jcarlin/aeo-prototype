import { mkdirSync, statSync } from "node:fs";
import { dirname } from "node:path";
import { logger } from "@aeo/core/observability/logger";
import { defaultDbPath } from "@aeo/core/storage/sqlite";
import type { Command } from "commander";
import { loadEnv } from "../env.js";

interface Check {
  readonly name: string;
  readonly status: "pass" | "warn" | "fail";
  readonly detail: string;
}

export function registerDoctorCommand(program: Command): void {
  program
    .command("doctor")
    .description("Verify environment, dependencies, and adapters.")
    .action(async () => {
      const checks: Check[] = [];

      // Node version
      const node = process.versions.node;
      const major = Number.parseInt(node.split(".")[0] ?? "0", 10);
      checks.push({
        name: "Node version",
        status: major >= 22 ? "pass" : "fail",
        detail: `v${node} (need ≥ 22)`,
      });

      // Env
      let env: ReturnType<typeof loadEnv> | null = null;
      try {
        env = loadEnv();
        checks.push({
          name: "Environment variables",
          status: "pass",
          detail: "parsed successfully",
        });
      } catch (e) {
        checks.push({
          name: "Environment variables",
          status: "fail",
          detail: (e as Error).message,
        });
      }

      // SQLite path writable
      try {
        const path = defaultDbPath();
        mkdirSync(dirname(path), { recursive: true });
        statSync(dirname(path));
        checks.push({ name: "SQLite directory", status: "pass", detail: dirname(path) });
      } catch (e) {
        checks.push({ name: "SQLite directory", status: "fail", detail: (e as Error).message });
      }

      // Adapters
      const apiKey = env?.ANTHROPIC_API_KEY;
      checks.push({
        name: "ModelProvider",
        status: apiKey ? "pass" : "warn",
        detail: apiKey ? "Anthropic (real)" : "InMemory (no ANTHROPIC_API_KEY)",
      });

      const airtableKey = env?.AIRTABLE_API_KEY;
      const baseId = env?.AIRTABLE_BASE_ID;
      checks.push({
        name: "StateStore",
        status: airtableKey && baseId ? "pass" : "warn",
        detail:
          airtableKey && baseId
            ? "Airtable (real)"
            : "InMemory (set AIRTABLE_API_KEY + AIRTABLE_BASE_ID for real)",
      });

      const placesKey = env?.GOOGLE_PLACES_API_KEY;
      checks.push({
        name: "PlacesClient",
        status: placesKey ? "pass" : "warn",
        detail: placesKey ? "Google Places (real)" : "InMemory (no GOOGLE_PLACES_API_KEY)",
      });

      checks.push({
        name: "GitHub mirror",
        status: env?.GITHUB_MIRROR_ENABLED ? "pass" : "warn",
        detail: env?.GITHUB_MIRROR_ENABLED
          ? "enabled"
          : "disabled (set GITHUB_MIRROR_ENABLED=true)",
      });

      // Playwright Chromium (best-effort)
      try {
        const { chromium } = await import("playwright");
        const path = chromium.executablePath();
        statSync(path);
        checks.push({ name: "Playwright Chromium", status: "pass", detail: path });
      } catch (e) {
        checks.push({
          name: "Playwright Chromium",
          status: "warn",
          detail: `not installed — run \`pnpm exec playwright install chromium\` (${(e as Error).message})`,
        });
      }

      printChecks(checks);
      const fails = checks.filter((c) => c.status === "fail").length;
      process.exit(fails > 0 ? 1 : 0);
    });
}

function printChecks(checks: readonly Check[]): void {
  const ICON: Readonly<Record<Check["status"], string>> = {
    pass: "[OK]  ",
    warn: "[WARN]",
    fail: "[FAIL]",
  };
  const maxName = checks.reduce((m, c) => Math.max(m, c.name.length), 0);
  for (const c of checks) {
    console.log(`${ICON[c.status]} ${c.name.padEnd(maxName)}  ${c.detail}`);
  }
  logger.flush?.();
}
