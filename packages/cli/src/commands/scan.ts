import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { runAuditOrchestrator } from "@aeo/agents/audit-orchestrator";
import { runGeneratorOrchestrator } from "@aeo/agents/generator-orchestrator";
import { crawlSite } from "@aeo/core/crawl/site";
import { BudgetExceededError } from "@aeo/core/errors";
import { createModelProvider } from "@aeo/core/llm/factory";
import type { ModelProvider } from "@aeo/core/llm/types";
import { logger } from "@aeo/core/observability/logger";
import { renderHtmlReport } from "@aeo/core/report/html";
import { buildReportJson } from "@aeo/core/report/json";
import { SqliteStore } from "@aeo/core/storage/sqlite";
import type { ArtifactRecord, ScanId, ScanRef } from "@aeo/core/types/scan";
import { PolicySchema, VerticalSchema } from "@aeo/core/types/scan";
import { sha256 } from "@aeo/core/util/hash";
import { createStateStore } from "@aeo/state/factory";
import type { StateStore } from "@aeo/state/types";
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

type CrawlOutput = Awaited<ReturnType<typeof crawlSite>>;
type AuditOutput = Awaited<ReturnType<typeof runAuditOrchestrator>>;
type GenerationOutput = Awaited<ReturnType<typeof runGeneratorOrchestrator>>;

interface TaskContext {
  crawl?: CrawlOutput;
  audit?: AuditOutput;
  generation?: GenerationOutput;
}

interface ScanRunDeps {
  readonly args: ScanArgs;
  readonly scanId: ScanId;
  readonly domain: string;
  readonly runDir: string;
  readonly storage: SqliteStore;
  readonly modelProvider: ModelProvider;
  readonly stateStore: StateStore;
  readonly stateRef: ScanRef;
  readonly budgetUsd: number;
}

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

  const deps: ScanRunDeps = {
    args,
    scanId,
    domain,
    runDir,
    storage,
    modelProvider,
    stateStore,
    stateRef,
    budgetUsd: env.BUDGET_USD_PER_SCAN,
  };

  const tasks = new Listr<TaskContext>(
    [
      { title: "Crawl", task: (ctx) => crawlStep(ctx, deps) },
      { title: "Audit", task: (ctx) => auditStep(ctx, deps) },
      { title: "Generate assets", task: (ctx) => generateStep(ctx, deps) },
      { title: "Render report", task: (ctx) => reportStep(ctx, deps) },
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

async function crawlStep(ctx: TaskContext, d: ScanRunDeps): Promise<void> {
  await d.stateStore.transition(d.stateRef, "crawling");
  ctx.crawl = await crawlSite(d.args.url, {
    scanId: d.scanId,
    maxPages: d.args.maxPages,
    skipRender: d.args.noRender,
    storage: d.storage,
  });
  d.storage.updateScan(d.scanId, {
    pagesCrawled: ctx.crawl.pages.length,
    cms: ctx.crawl.cms.name,
    jsOnlyPct: ctx.crawl.jsOnlyPct,
  });
}

async function auditStep(ctx: TaskContext, d: ScanRunDeps): Promise<void> {
  if (!ctx.crawl) throw new Error("crawl missing");
  ctx.audit = await runAuditOrchestrator({
    crawl: ctx.crawl,
    vertical: d.args.vertical,
    modelProvider: d.modelProvider,
    budgetUsd: d.budgetUsd,
  });
  await d.stateStore.transition(d.stateRef, "audited");
  await d.stateStore.update(d.stateRef, {
    auditScore: ctx.audit.score,
    cms: ctx.crawl.cms.name,
    jsOnlyPct: ctx.crawl.jsOnlyPct,
    pagesCrawled: ctx.crawl.pages.length,
  });
  d.storage.updateScan(d.scanId, { auditScore: ctx.audit.score });
  for (const finding of ctx.audit.findings) {
    d.storage.insertFinding(d.scanId, finding);
  }
}

async function generateStep(ctx: TaskContext, d: ScanRunDeps): Promise<void> {
  if (!ctx.crawl || !ctx.audit) throw new Error("crawl/audit missing");
  ctx.generation = await runGeneratorOrchestrator({
    input: {
      crawl: ctx.crawl,
      audit: ctx.audit,
      vertical: d.args.vertical,
      city: d.args.city,
      policy: d.args.policy,
      modelProvider: d.modelProvider,
    },
    outputDir: d.runDir,
    budgetUsd: d.budgetUsd,
  });
  for (const artifact of ctx.generation.artifacts) {
    d.storage.insertArtifact({
      scanId: d.scanId,
      kind: artifact.kind,
      path: artifact.path,
      sha256: artifact.sha256,
      sizeBytes: artifact.sizeBytes,
    });
    await d.stateStore.attachArtifact(d.stateRef, artifact.kind, artifact.path);
  }
  await d.stateStore.transition(d.stateRef, "assets-generated");
}

async function reportStep(ctx: TaskContext, d: ScanRunDeps): Promise<void> {
  if (!ctx.crawl || !ctx.audit || !ctx.generation) {
    throw new Error("missing inputs for report");
  }
  const html = renderHtmlReport({
    crawl: ctx.crawl,
    audit: ctx.audit,
    vertical: d.args.vertical,
    city: d.args.city,
    artifacts: ctx.generation.artifacts,
  });
  const json = buildReportJson({
    crawl: ctx.crawl,
    audit: ctx.audit,
    vertical: d.args.vertical,
    city: d.args.city,
    artifacts: ctx.generation.artifacts,
  });
  writeReport(d.runDir, html, json, ctx.generation.artifacts, d.scanId, d.domain, d.storage);
  d.storage.updateScan(d.scanId, { auditScore: ctx.audit.score });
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
  const jsonContent = JSON.stringify(json, null, 2);
  const auditContent = JSON.stringify(
    { scanId, findings: json.findings, byCheck: json.byCheck },
    null,
    2,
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
  const manifestContent = JSON.stringify(manifest, null, 2);

  const reportArtifacts: ReadonlyArray<{
    path: string;
    content: string;
    kind: ArtifactRecord["kind"];
  }> = [
    { path: "report.html", content: html, kind: "report-html" },
    { path: "report.json", content: jsonContent, kind: "report-json" },
    { path: "audit.json", content: auditContent, kind: "audit-json" },
    { path: "manifest.json", content: manifestContent, kind: "manifest" },
  ];

  for (const { path, content, kind } of reportArtifacts) {
    writeFileSync(join(runDir, path), content, "utf-8");
    storage.insertArtifact({
      scanId,
      kind,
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
