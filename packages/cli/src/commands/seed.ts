import { logger } from "@aeo/core/observability/logger";
import { VerticalSchema } from "@aeo/core/types/scan";
import { createPlacesClient } from "@aeo/places/factory";
import { createStateStore } from "@aeo/state/factory";
import type { Command } from "commander";
import { z } from "zod";

const SeedArgsSchema = z.object({
  city: z.string().min(1),
  vertical: VerticalSchema,
  limit: z.number().int().positive().max(50).default(10),
});

export function registerSeedCommand(program: Command): void {
  program
    .command("seed")
    .description("Bootstrap a batch of queued scans from Google Places (or InMemory fixtures).")
    .requiredOption("--city <city>")
    .requiredOption("--vertical <vertical>")
    .option("--limit <n>", "max places to seed", (v) => Number.parseInt(v, 10), 10)
    .action(async (options: Record<string, unknown>) => {
      const args = SeedArgsSchema.parse({
        city: options["city"],
        vertical: options["vertical"],
        limit: typeof options["limit"] === "number" ? options["limit"] : 10,
      });
      const places = createPlacesClient();
      const stateStore = createStateStore();
      const results = await places.search({
        city: args.city,
        vertical: args.vertical,
        limit: args.limit,
      });
      logger.info({ found: results.length, source: places.name }, "seed: places returned");
      let created = 0;
      for (const p of results) {
        const ref = await stateStore.createScan({
          domain: p.domain,
          vertical: args.vertical,
          city: args.city,
        });
        created++;
        console.log(`  queued ${p.domain.padEnd(40)} scanId=${ref.id}`);
      }
      console.log(`\nCreated ${created} queued scan(s) via ${stateStore.name} StateStore.`);
    });
}
