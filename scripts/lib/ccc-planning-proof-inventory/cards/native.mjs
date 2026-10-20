/* FNXC:CccPlanningProof 2026-10-16-10:16: Native composition binds all twelve stages without startup I/O. Offline fixtures exercise explicit prompts, acknowledged publication, replay-stable C6 inputs, real probe tools, refusal before research grants, and revision-aware technical and operator provenance. Provider/session and persistence ports are synthetic here; PostgreSQL counters, native confinement and live product acceptance remain separate gates. Native-context tests are owned by the WR card. */
const FILES = Object.freeze([
  "src/__tests__/ccc-planning-native-composition.test.ts",
  "src/__tests__/ccc-planning-native-preflight.test.ts",
  "src/__tests__/ccc-planning-native-prompts.test.ts",
  "src/__tests__/ccc-planning-native-publication.test.ts",
  "src/__tests__/ccc-planning-native-technical-proof.test.ts",
]);
const COMMAND = Object.freeze({ packageFilter: "@fusion/engine", project: "engine-default", config: null,
  files: FILES, platform: "any", needsPostgres: false, timeoutMs: 120_000 });
const NAMES = Object.freeze([
  "native planning composition > constructs all native stages and review/recovery ports without reading settings or touching a target",
  "native preflight fixture > freezes replay-stable nonces, exact scratch bytes and valid ordered probe prompts",
  "native preflight fixture > offers the real researcher submission tool with a bounded refused probe schema",
  "native preflight fixture > runs real probe tools and records native publications while fetchFault=false",
  "native preflight fixture > runs real probe tools and records native publications while fetchFault=true",
  "native planning prompt packets > renders planner with only explicit sealed input references and the approved writer route",
  "native planning prompt packets > gives intent a safe decision example and requires exact sealed context references",
  "native planning prompt packets > names the original request reference for intent before any operator answer exists",
  "native planning prompt packets > keeps the initial request and operator answer visible while refusing an unknown text input",
  "native planning prompt packets > renders G7 from the one task named by the native review lineage",
  "native planning publication > binds verifier JSON submission to the actual terminal producer and native lease fence",
  "native planning publication > refuses a valid but wrong schema for an allowed artifact kind before native publication",
  "native planning publication > refuses decision context with wrong digest before native publication",
  "native planning publication > refuses decision context with unknown key before native publication",
  "native planning publication > accepts decision context only as an exact subset of sealed inputs",
  "native technical proof across operator answer revisions > inherits the original runtime and authority bound C6 proof without rewriting its revision",
  "native technical proof across operator answer revisions > still rejects past model-derived material and a technical receipt bound to another runtime",
  "native technical proof across operator answer revisions > preserves a prior operator answer after another revision while refusing its old question as a current stage input",
  "native technical proof across operator answer revisions > seals a prior operator answer without exposing its historical question as a packet input",
  "native technical proof across operator answer revisions > retains the exact historical answered question only as provenance in a current spec-ready closure",
]);
export const TARGETED = Object.freeze([Object.freeze({ id: "native-planning-composition", ...COMMAND, closure: "files", expectedNames: Object.freeze([]) })]);
export const OFFLINE = Object.freeze([Object.freeze({ id: "native-planning-composition-names", ...COMMAND, closure: "names", expectedNames: NAMES })]);
