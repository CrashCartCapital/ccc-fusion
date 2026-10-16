/* FNXC:CccPlanningProofInventory 2026-10-16-10:08: IB2 runs executable author/compile against real disposable Git objects and native PostgreSQL import/IM1 recovery. Import tests label baseline/head/conformance seams explicitly; they neither execute nor prove the blocked native checkout, live provider acceptance, or J04 completion. */
const groups = [
  { id: "ib2-native-compilation", needsPostgres: false, file: "src/__tests__/ccc-planning-native-compilation.real-git.test.ts", suite: "native planning preparation compilation", names: [
    "compiles clarified request quotes from sealed answer inputs without rewriting the original request",
    "parks only typed native import response uncertainty and propagates unrelated failures",
    "parks provider pin drift as a provider prerequisite without importing",
    "skips import in Spec mode before opening compiler, target or authority effects",
    "authors and compiles real B1 objects in a disposable clone while preserving the target and model documents",
    "binds actual target facts before baseline creation while deriving executable custody only from the exact B1 clone",
  ] },
  { id: "ib2-native-import", needsPostgres: true, file: "src/__tests__/ccc-planning-import-bridge.real-pg.test.ts", suite: "planning import bridge (IB2, PostgreSQL)", names: [
    "G6 parks an insufficient native deadline before baseline, intent or importer effects",
    "runs baseline before shared conformance and publishes no intent after conformance refusal",
    "refuses observed target HEAD drift before intent and importer effects",
    "rejects a combo writer before baseline and import effects",
    "stores the deadline-headroom clamp once and reuses exact bounds after a crash before intent",
    "recovers a real lost_response_after_commit with one native import row through a labelled baseline seam",
    "preserves the explicit native checkout gate without publishing an intent or calling the importer",
    "resumes an interrupted packet publication using the same durable limits and exact compiler bytes",
    "rejects a newer specification publication even when its slot version restarts at one",
    "records the actual immutable Build authority separately from admission in the import intent",
    "refuses authority bytes that differ from the consumed Build grant before target effects",
    "refuses a changed caller write scope after durable bounds without creating an import",
    "revalidates a resumed pre-link intent and restores importing under the new native lease",
  ] },
];
const command = (group) => ({ packageFilter: "@fusion/engine", project: "engine-default", config: null,
  files: Object.freeze([group.file]), platform: "any", needsPostgres: group.needsPostgres, timeoutMs: 120_000 });
export const TARGETED = Object.freeze(groups.map((group) => Object.freeze({ ...command(group), id: group.id,
  closure: "files", expectedNames: Object.freeze([]) })));
export const OFFLINE = Object.freeze(groups.map((group) => Object.freeze({ ...command(group), id: `${group.id}-names`,
  closure: "names", expectedNames: Object.freeze(group.names.map((name) => `${group.suite} > ${name}`)) })));
