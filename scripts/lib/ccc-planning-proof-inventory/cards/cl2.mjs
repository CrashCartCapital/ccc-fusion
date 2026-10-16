/* FNXC:CccPlanningProof 2026-10-16-09:55:
CL2 proves public CLI admission, bounded request scope, immutable native qualification caches, and native PostgreSQL idempotency.
Runtime/provider/qualification ports are injected for admission DB tests; they make no live-model claim. The explicit qualifier's native generator is separately fail-closed outside an installed exact runtime.
*/
const ENGINE_FILES = Object.freeze([
  "src/__tests__/ccc-planning-g0.test.ts",
  "src/__tests__/ccc-planning-g0-native.test.ts"
]);
const CLI_FILES = Object.freeze([
  "src/commands/__tests__/plan-start.test.ts",
  "src/commands/__tests__/plan.test.ts",
  "src/commands/__tests__/ccc-planning-qualification.test.ts"
]);
const CLI_OWN_FILES = Object.freeze([
  "src/commands/__tests__/plan-start.test.ts",
  "src/commands/__tests__/ccc-planning-qualification.test.ts"
]);
const PG_FILES = Object.freeze([
  "src/__tests__/ccc-planning-g0.real-pg.test.ts"
]);
const ENGINE_NAMES = Object.freeze([
  "CL2 native qualification cache > refuses an absent certificate without creating qualification scratch",
  "CL2 native qualification cache > refuses a mutable certificate before trusting any asserted native probe",
  "CL2 native qualification cache > refuses an immutable cache bound to another runtime",
  "CL2 native qualification cache > refuses source-runtime qualification before native probes or file creation",
  "CL2 G0 admission > admits fourteen planning nodes and replays the identical run after read-only qualification without another write",
  "CL2 G0 admission > refuses receipt before project open, qualification or admission",
  "CL2 G0 admission > refuses expiry before project open, qualification or admission",
  "CL2 G0 admission > refuses floating model before project open, qualification or admission",
  "CL2 G0 admission > refuses caps before project open, qualification or admission",
  "CL2 G0 admission > refuses large before project open, qualification or admission",
  "CL2 G0 admission > refuses source policy before project open, qualification or admission",
  "CL2 G0 admission > refuses deadline before project open, qualification or admission",
  "CL2 G0 admission > refuses endpoint before project open, qualification or admission",
  "CL2 G0 admission > refuses a flipped typed confirmation before any dependency effect",
  "CL2 G0 admission > rejects empty request before effects",
  "CL2 G0 admission > rejects oversized request before effects",
  "CL2 G0 admission > rejects requirement grammar request before effects",
  "CL2 G0 admission > rejects AC grammar request before effects",
  "CL2 G0 admission > rejects env path request before effects",
  "CL2 G0 admission > rejects agentsecrets path request before effects",
  "CL2 G0 admission > rejects secrets directory request before effects",
  "CL2 G0 admission > rejects envrc path request before effects",
  "CL2 G0 admission > rejects npmrc path request before effects",
  "CL2 G0 admission > normalizes line endings and admits the maximum normalized UTF-8 byte length",
  "CL2 G0 admission > refuses malformed UTF-8 and mismatched request bytes",
  "CL2 G0 admission > refuses NUL request content before opening the store",
  "CL2 G0 admission > refuses runtime and provider drift before target checks and qualification",
  "CL2 G0 admission > refuses target without admission and releases any opened layer",
  "CL2 G0 admission > refuses qualification without admission and releases any opened layer",
  "CL2 G0 admission > refuses toolchain without admission and releases any opened layer"
]);
const CLI_NAMES = Object.freeze([
  "CL2 explicit native qualification command > rejects usage before invoking native qualification",
  "CL2 explicit native qualification command > refuses an operator-supplied digest that differs from installed identity",
  "CL2 explicit native qualification command > refuses a provisioned target with no ownership marker",
  "CL2 explicit native qualification command > hands the receipted runtime identity to the native qualifier after verifying the owned root",
  "CL2 plan start > retains every start flag and the default actor and emits the admitted contract",
  "CL2 plan start > accepts a trimmed explicit start actor",
  "CL2 plan start > emits PLAN_USAGE before admission for malformed flags"
]);
const PG_NAMES = Object.freeze([
  "CL2 G0 PostgreSQL admission > persists one native admission and returns the same run on replay within five seconds",
  "CL2 G0 PostgreSQL admission > refuses a flipped authority confirmation with zero admission rows",
  "CL2 G0 PostgreSQL admission > serializes concurrent identical admissions to one native run"
]);
const engine = { packageFilter: "@fusion/engine", project: "engine-default", config: null, platform: "any", timeoutMs: 120_000 };
const cli = { packageFilter: "@runfusion/fusion", project: null, config: null, platform: "any", timeoutMs: 120_000 };
export const TARGETED = Object.freeze([
  Object.freeze({ id: "cl2-engine-admission", ...engine, files: ENGINE_FILES, needsPostgres: false, closure: "files", expectedNames: Object.freeze([]) }),
  Object.freeze({ id: "cl2-cli-admission", ...cli, files: CLI_FILES, needsPostgres: false, closure: "files", expectedNames: Object.freeze([]) }),
  Object.freeze({ id: "cl2-postgres-admission", ...engine, files: PG_FILES, needsPostgres: true, closure: "files", expectedNames: Object.freeze([]) }),
]);
export const OFFLINE = Object.freeze([
  Object.freeze({ id: "cl2-engine-admission-names", ...engine, files: ENGINE_FILES, needsPostgres: false, closure: "names", expectedNames: ENGINE_NAMES }),
  Object.freeze({ id: "cl2-cli-admission-names", ...cli, files: CLI_OWN_FILES, needsPostgres: false, closure: "names", expectedNames: CLI_NAMES }),
  Object.freeze({ id: "cl2-postgres-admission-names", ...engine, files: PG_FILES, needsPostgres: true, closure: "names", expectedNames: PG_NAMES }),
]);
