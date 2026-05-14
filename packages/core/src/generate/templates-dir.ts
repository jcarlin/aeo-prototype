import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Resolve the absolute path to a subdirectory of the repo-root `templates/`
 * tree. The relative path is identical from both `packages/core/dist/generate/`
 * and `packages/core/src/generate/`, so a single helper works for compiled
 * and source runs.
 */
export function templatesDir(...subdirs: readonly string[]): string {
  const here = dirname(fileURLToPath(import.meta.url));
  return join(here, "..", "..", "..", "..", "templates", ...subdirs);
}
