import { z } from "zod";

const EnvSchema = z.object({
  ANTHROPIC_API_KEY: z.string().optional(),
  MODEL_DEFAULT: z.string().default("claude-sonnet-4-5"),

  AIRTABLE_API_KEY: z.string().optional(),
  AIRTABLE_BASE_ID: z.string().optional(),

  GITHUB_MIRROR_ENABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((s) => s === "true"),
  GITHUB_TOKEN: z.string().optional(),
  GITHUB_OWNER: z.string().optional(),
  GITHUB_REPO: z.string().optional(),

  GOOGLE_PLACES_API_KEY: z.string().optional(),

  AEO_STATE_DIR: z.string().optional(),
  AEO_OUTPUT_DIR: z.string().default("./out"),
  LOG_LEVEL: z.string().default("info"),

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
