/**
 * Enforce the package dependency graph:
 *   cli ─→ core, agents, state, places
 *   agents ─→ core, state (and packages/core/src/llm — via core re-exports)
 *   core ↛ agents  (NEVER)
 *   core ↛ cli, state, places, mcp-server
 *   state ↛ cli, agents, core (except types)
 */
module.exports = {
  forbidden: [
    {
      name: "core-cannot-import-agents",
      severity: "error",
      from: { path: "^packages/core/" },
      to: { path: "^packages/agents/" },
    },
    {
      name: "core-cannot-import-cli",
      severity: "error",
      from: { path: "^packages/core/" },
      to: { path: "^packages/cli/" },
    },
    {
      name: "core-cannot-import-state",
      severity: "error",
      from: { path: "^packages/core/" },
      to: { path: "^packages/state/" },
    },
    {
      name: "state-cannot-import-agents-or-cli",
      severity: "error",
      from: { path: "^packages/state/" },
      to: { path: "^packages/(agents|cli)/" },
    },
    {
      name: "no-circular",
      severity: "error",
      from: {},
      to: { circular: true },
    },
    {
      name: "no-orphans",
      severity: "warn",
      from: {
        orphan: true,
        pathNot: ["\\.d\\.ts$", "(^|/)tsconfig\\.json$", "(^|/)\\.eslintrc"],
      },
      to: {},
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    tsConfig: { fileName: "tsconfig.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default"],
    },
  },
};
