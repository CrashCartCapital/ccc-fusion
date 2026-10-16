/*
FNXC:CccPlanningProof 2026-10-16-09:12:
C6 closes offline output-guard, exact-provider-pin and native-session preflight invariants. The tests inject model/session
effects and invoke the real C2 probe wrappers; no PostgreSQL or provider call is made. A clean fixture yields exactly nine
acknowledged calls over three lineages; corrupt output, routes, echoes, tool counts, edits and researcher fetch fail closed.
The name-closed lane prevents a skipped, renamed or missing assertion from passing qualification.
*/
const FILES = Object.freeze([
  "src/__tests__/ccc-degenerate-output.test.ts",
  "src/__tests__/ccc-tool-fidelity-preflight.test.ts",
  "src/__tests__/ccc-provider-pins.test.ts",
]);
const COMMAND = Object.freeze({ packageFilter: "@fusion/engine", project: "engine-default", config: null,
  files: FILES, platform: "any", needsPostgres: false, timeoutMs: 120_000 });
const GUARD = "C6 degenerate output";
const PINS = "C6 provider pins";
const PREFLIGHT = "C6 tool fidelity preflight";
const NAMES = Object.freeze([
  `${GUARD} > refuses M3 reasoning without visible output`,
  `${GUARD} > counts placeholders split across stream deltas without double counting the tail`,
  `${GUARD} > detects zero-width padding and repetitive text in bounded windows`,
  `${GUARD} > rejects unstructured tools and consecutive tool-free messages`,
  `${GUARD} > accepts structured tools with empty visible text and resets the streak`,
  `${GUARD} > inspects windows within a large chunk and refuses invalid limits`,
  `${PINS} > accepts the exact canonical pin independently of key order`,
  ...["missing", "not-loopback", "api-key-present", "model-count", "model-id", "provenance-present", "sync-enabled", "digest"]
    .map((reason) => `${PINS} > refuses ${reason} drift`),
  `${PINS} > refuses duplicate provider identifiers`,
  `${PINS} > rejects a freshly digested floating model and unsupported transport`,
  `${PREFLIGHT} > uses three native lineages and exactly nine acknowledged calls with per-tool aborts`,
  ...["extra-key", "route", "missing-receipt", "wrong-edit", "wrong-tool", "duplicate-tool"]
    .map((fault) => `${PREFLIGHT} > blocks ${fault} and publishes the actual failed observation`),
  `${PREFLIGHT} > qualifies observed upstream identity while preserving raw receipt values`,
  `${PREFLIGHT} > refuses researcher fetch in probe mode before any grant spend`,
  `${PREFLIGHT} > caps each lineage at three probes and refuses stale or duplicate observations`,
  `${PREFLIGHT} > reports charged missing-receipt spend from the ledger and rejects invalid counters`,
  `${PREFLIGHT} > suppresses every later tool after an uninhabitable first tool schema aborts`,
]);
/** @type {readonly import("../../ccc-closed-vitest-results.mjs").ClosedSuiteCommand[]} */
export const TARGETED = Object.freeze([
  Object.freeze({ id: "c6-model-preflight-pins", ...COMMAND, closure: "files", expectedNames: Object.freeze([]) }),
]);
/** @type {readonly import("../../ccc-closed-vitest-results.mjs").ClosedSuiteCommand[]} */
export const OFFLINE = Object.freeze([
  Object.freeze({ id: "c6-model-preflight-pins-names", ...COMMAND, closure: "names", expectedNames: NAMES }),
]);
