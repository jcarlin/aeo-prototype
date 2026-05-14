import { z } from "zod";

// Each prefix-constrained key validates its format only when set; the
// outermost `.optional()` keeps the keys legitimately optional so `aeo doctor`
// can run without them. Per SCHEMAS.md §"Environment variables".
const EnvSchema = z.object({
  ANTHROPIC_API_KEY: z.string().startsWith("sk-ant-").optional(),
  MODEL_DEFAULT: z.string().default("claude-sonnet-4-5"),

  AIRTABLE_API_KEY: z.string().startsWith("pat").optional(),
  AIRTABLE_BASE_ID: z.string().startsWith("app").optional(),

  GITHUB_MIRROR_ENABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((s) => s === "true"),
  GITHUB_TOKEN: z.string().min(1).optional(),
  GITHUB_OWNER: z.string().min(1).optional(),
  GITHUB_REPO: z.string().min(1).optional(),

  GOOGLE_PLACES_API_KEY: z.string().min(1).optional(),

  AEO_STATE_DIR: z.string().optional(),
  AEO_OUTPUT_DIR: z.string().default("./out"),
  LOG_LEVEL: z.enum(["trace", "debug", "info", "warn", "error", "fatal", "silent"]).default("info"),

  BUDGET_USD_PER_SCAN: z
    .string()
    .default("0.50")
    .transform((s) => {
      const n = Number.parseFloat(s);
      return Number.isFinite(n) && n > 0 ? n : 0.5;
    }),
});

export type AeoEnv = z.infer<typeof EnvSchema>;

export function loadEnv(env: NodeJS.ProcessEnv = process.env): AeoEnv {
  return EnvSchema.parse(env);
}
