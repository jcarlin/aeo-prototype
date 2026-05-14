import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { runAuditOrchestrator } from "@aeo/agents/audit-orchestrator";
import { runGeneratorOrchestrator } from "@aeo/agents/generator-orchestrator";
import { crawlSite } from "@aeo/core/crawl/site";
import { BudgetExceededError } from "@aeo/core/errors";
import { createModelProvider } from "@aeo/core/llm/factory";
import { logger } from "@aeo/core/observability/logger";
import { renderHtmlReport } from "@aeo/core/report/html";
import { buildReportJson } from "@aeo/core/report/json";
import { SqliteStore } from "@aeo/core/storage/sqlite";
import type { ArtifactRecord, ScanId } from "@aeo/core/types/scan";
import { PolicySchema, VerticalSchema } from "@aeo/core/types/scan";
import { sha256 } from "@aeo/core/util/hash";
import { createStateStore } from "@aeo/state/factory";
import type { Command } from "commander";
import { Listr } from "listr2";
import { ulid } from "ulid";
import { z } from "zod";
import { loadEnv } from "../env.js";

const ScanArgsSchema = z.object({
  url: z.string().url(),
  vertical: VerticalSchema,
  city: z.string().min(1),
  maxPages: z.number().int().positive().max(200).default(25),
  outputDir: z.string().default("./out"),
  noRender: z.boolean().default(false),
  dryRun: z.boolean().default(false),
  policy: PolicySchema.default("allow-citations-block-training"),
  noState: z.boolean().default(false),
});

export type ScanArgs = z.infer<typeof ScanArgsSchema>;

export function registerScanCommand(program: Command): void {
  program
    .command("scan <url>")
    .description("Run a full AEO audit on a website and produce remediation assets.")
    .requiredOption(
      "--vertical <vertical>",
      "plumber | dentist | lawyer | contractor | restaurant | other",
    )
    .requiredOption("--city <city>", 'e.g. "Austin, TX"')
    .option("--max-pages <n>", "max pages to crawl (default 25)", (v) => Number.parseInt(v, 10), 25)
    .option("--output-dir <path>", "output dir (default ./out)", "./out")
    .option("--no-render", "skip Playwright rendering (static only)")
    .option("--dry-run", "skip LLM calls (use InMemory provider)")
    .option("--policy <policy>", "robots.txt policy", "allow-citations-block-training")
    .option("--no-state", "skip Airtable / state-store writes")
    .action(async (url: string, options: Record<string, unknown>) => {
      const parsed = ScanArgsSchema.parse({
        url,
        vertical: options["vertical"],
        city: options["city"],
        maxPages: typeof options["maxPages"] === "number" ? options["maxPages"] : 25,
        outputDir: typeof options["outputDir"] === "string" ? options["outputDir"] : "./out",
        // commander --no-X options invert: when the user passes --no-render,
        // options.render === false. We expose noRender to keep zod's optional pattern.
        noRender: options["render"] === false,
        dryRun: options["dryRun"] === true,
        policy: options["policy"] ?? "allow-citations-block-training",
        noState: options["state"] === false,
      });
      await runScan(parsed);
    });
}

export async function runScan(args: ScanArgs): Promise<{ outputDir: string; scanId: ScanId }> {
  const env = loadEnv();
  logger.level = env.LOG_LEVEL;

  const domain = new URL(args.url).hostname.toLowerCase().replace(/^www\./, "");
  const scanId = ulid() as ScanId;
  const runDir = join(resolve(args.outputDir), domain, scanId);
  mkdirSync(runDir, { recursive: true });

  const storage = new SqliteStore();
  storage.insertScan({
    id: scanId,
    domain,
    vertical: args.vertical,
    city: args.city,
    state: "queued",
    createdAt: new Date().toISOString(),
  });

  const modelProvider = createModelProvider({ storage, dryRun: args.dryRun });
  const stateStore = createStateStore({ disabled: args.noState });
  const stateRef = await stateStore.createScan(
    { domain, vertical: args.vertical, city: args.city },
    scanId,
  );

  const tasks = new Listr<{
    crawl?: Awaited<ReturnType<typeof crawlSite>>;
    audit?: Awaited<ReturnType<typeof runAuditOrchestrator>>;
    generation?: Awaited<ReturnType<typeof runGeneratorOrchestrator>>;
  }>(
    [
      {
        title: "Crawl",
        task: async (ctx) => {
          await stateStore.transition(stateRef, "crawling");
          ctx.crawl = await crawlSite(args.url, {
            scanId,
            maxPages: args.maxPages,
            skipRender: args.noRender,
            storage,
          });
          storage.updateScan(scanId, {
            pagesCrawled: ctx.crawl.pages.length,
            cms: ctx.crawl.cms.name,
            jsOnlyPct: ctx.crawl.jsOnlyPct,
          });
        },
      },
      {
        title: "Audit",
        task: async (ctx) => {
          if (!ctx.crawl) throw new Error("crawl missing");
          ctx.audit = await runAuditOrchestrator({
            crawl: ctx.crawl,
            vertical: args.vertical,
            modelProvider,
            budgetUsd: env.BUDGET_USD_PER_SCAN,
          });
          await stateStore.transition(stateRef, "audited");
          await stateStore.update(stateRef, {
            auditScore: ctx.audit.score,
            cms: ctx.crawl.cms.name,
            jsOnlyPct: ctx.crawl.jsOnlyPct,
            pagesCrawled: ctx.crawl.pages.length,
          });
          storage.updateScan(scanId, { auditScore: ctx.audit.score });
          for (const finding of ctx.audit.findings) {
            storage.insertFinding(scanId, finding);
          }
        },
      },
      {
        title: "Generate assets",
        task: async (ctx) => {
          if (!ctx.crawl || !ctx.audit) throw new Error("crawl/audit missing");
          ctx.generation = await runGeneratorOrchestrator({
            input: {
              crawl: ctx.crawl,
              audit: ctx.audit,
              vertical: args.vertical,
              city: args.city,
              policy: args.policy,
              modelProvider,
            },
            outputDir: runDir,
            budgetUsd: env.BUDGET_USD_PER_SCAN,
          });
          for (const artifact of ctx.generation.artifacts) {
            storage.insertArtifact({
              scanId,
              kind: artifact.kind,
              path: artifact.path,
              sha256: artifact.sha256,
              sizeBytes: artifact.sizeBytes,
            });
            await stateStore.attachArtifact(stateRef, artifact.kind, artifact.path);
          }
          await stateStore.transition(stateRef, "assets-generated");
        },
      },
      {
        title: "Render report",
        task: async (ctx) => {
          if (!ctx.crawl || !ctx.audit || !ctx.generation) {
            throw new Error("missing inputs for report");
          }
          const html = renderHtmlReport({
            crawl: ctx.crawl,
            audit: ctx.audit,
            vertical: args.vertical,
            city: args.city,
            artifacts: ctx.generation.artifacts,
          });
          const json = buildReportJson({
            crawl: ctx.crawl,
            audit: ctx.audit,
            vertical: args.vertical,
            city: args.city,
            artifacts: ctx.generation.artifacts,
          });
          writeReport(runDir, html, json, ctx.generation.artifacts, scanId, domain, storage);
          storage.updateScan(scanId, { auditScore: ctx.audit.score });
        },
      },
    ],
    { rendererOptions: { collapseSubtasks: false } },
  );

  try {
    await tasks.run();
    logger.info({ scanId, outputDir: runDir }, "scan: complete");
    return { outputDir: runDir, scanId };
  } catch (err) {
    await stateStore.transition(stateRef, "error", { notes: (err as Error).message });
    storage.updateScan(scanId, { state: "error" });
    writeErrorReport(runDir, err as Error);
    if (err instanceof BudgetExceededError) {
      throw err;
    }
    throw err;
  } finally {
    storage.close();
  }
}

function writeReport(
  runDir: string,
  html: string,
  json: ReturnType<typeof buildReportJson>,
  artifacts: readonly ArtifactRecord[],
  scanId: ScanId,
  domain: string,
  storage: SqliteStore,
): void {
  const htmlPath = "report.html";
  const jsonPath = "report.json";
  const auditPath = "audit.json";
  const manifestPath = "manifest.json";

  writeFileSync(join(runDir, htmlPath), html, "utf-8");
  writeFileSync(join(runDir, jsonPath), JSON.stringify(json, null, 2), "utf-8");
  writeFileSync(
    join(runDir, auditPath),
    JSON.stringify({ scanId, findings: json.findings, byCheck: json.byCheck }, null, 2),
    "utf-8",
  );
  const manifest = {
    scan_id: scanId,
    domain,
    generated_at: json.generatedAt,
    tool_version: json.toolVersion,
    rubric_version: json.rubricVersion,
    artifacts: artifacts.map((a) => ({
      kind: a.kind,
      path: a.path,
      sha256: a.sha256,
      size_bytes: a.sizeBytes,
    })),
  };
  writeFileSync(join(runDir, manifestPath), JSON.stringify(manifest, null, 2), "utf-8");
  for (const [path, content] of [
    [htmlPath, html],
    [jsonPath, JSON.stringify(json, null, 2)],
    [auditPath, JSON.stringify({}, null, 2)],
    [manifestPath, JSON.stringify(manifest, null, 2)],
  ] as const) {
    const kind =
      path === htmlPath
        ? "report-html"
        : path === jsonPath
          ? "report-json"
          : path === auditPath
            ? "audit-json"
            : "manifest";
    storage.insertArtifact({
      scanId,
      kind: kind as ArtifactRecord["kind"],
      path,
      sha256: sha256(content),
      sizeBytes: Buffer.byteLength(content, "utf-8"),
    });
  }
}

function writeErrorReport(runDir: string, err: Error): void {
  const payload = {
    error: err.message,
    name: err.name,
    stack: err.stack,
    timestamp: new Date().toISOString(),
  };
  writeFileSync(join(runDir, "report-error.json"), JSON.stringify(payload, null, 2), "utf-8");
}
