#!/usr/bin/env node
import { BudgetExceededError } from "@aeo/core/errors";
import { logger } from "@aeo/core/observability/logger";
import { Command } from "commander";
import { registerDoctorCommand } from "./commands/doctor.js";
import { registerScanAllCommand } from "./commands/scan-all.js";
import { registerScanCommand } from "./commands/scan.js";
import { registerSeedCommand } from "./commands/seed.js";

async function main(): Promise<void> {
  const program = new Command();
  program
    .name("aeo")
    .description("CLI that audits an SMB website for AI search visibility.")
    .version("0.1.0");

  registerScanCommand(program);
  registerScanAllCommand(program);
  registerSeedCommand(program);
  registerDoctorCommand(program);

  try {
    await program.parseAsync(process.argv);
  } catch (err) {
    if (err instanceof BudgetExceededError) {
      logger.error({ err }, "scan aborted — budget exceeded");
      process.exitCode = 1;
      return;
    }
    logger.error({ err }, "scan failed");
    process.exitCode = 1;
  }
}

main().catch((err) => {
  // Last-resort catch for un-handled promise rejections during commander setup.
  logger.error({ err }, "fatal");
  process.exitCode = 1;
});
