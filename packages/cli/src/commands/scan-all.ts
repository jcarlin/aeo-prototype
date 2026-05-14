import type { Command } from "commander";
import { z } from "zod";
import { logger } from "@aeo/core/observability/logger";
import { PolicySchema, ScanStateSchema, type ScanId } from "@aeo/core/types/scan";
import { createStateStore } from "@aeo/state/factory";
import { runScan } from "./scan.js";

const ScanAllArgsSchema = z.object({
  state: ScanStateSchema.default("queued"),
  vertical: z.string().optional(),
  city: z.string().optional(),
  outputDir: z.string().default("./out"),
  policy: PolicySchema.default("allow-citations-block-training"),
  noRender: z.boolean().default(false),
  dryRun: z.boolean().default(false),
});

export function registerScanAllCommand(program: Command): void {
  program
    .command("scan-all")
    .description("Run aeo scan against every state-store row in a given state.")
    .option("--state <state>", "queued | crawling | audited | ...", "queued")
    .option("--output-dir <path>", "output dir", "./out")
    .option("--policy <policy>", "robots.txt policy", "allow-citations-block-training")
    .option("--no-render", "skip Playwright rendering")
    .option("--dry-run", "skip LLM calls")
    .action(async (options: Record<string, unknown>) => {
      const args = ScanAllArgsSchema.parse({
        state: options["state"] ?? "queued",
        outputDir: typeof options["outputDir"] === "string" ? options["outputDir"] : "./out",
        noRender: options["render"] === false,
        dryRun: options["dryRun"] === true,
        policy: options["policy"] ?? "allow-citations-block-training",
      });
      const stateStore = createStateStore();
      const refs = await stateStore.findByState(args.state);
      logger.info({ count: refs.length, state: args.state }, "scan-all: queued");
      let ok = 0;
      let failed = 0;
      for (const ref of refs) {
        const record = await stateStore.get(ref.id as ScanId);
        if (!record) continue;
        try {
          await runScan({
            url: `https://${record.domain}`,
            vertical: record.vertical,
            city: record.city,
            maxPages: 25,
            outputDir: args.outputDir,
            noRender: args.noRender,
            dryRun: args.dryRun,
            policy: args.policy,
            noState: false,
          });
          ok++;
        } catch (err) {
          failed++;
          logger.error({ err, scanId: ref.id }, "scan-all: scan failed");
        }
      }
      console.log(`\nscan-all complete: ${ok} succeeded, ${failed} failed (of ${refs.length}).`);
    });
}
