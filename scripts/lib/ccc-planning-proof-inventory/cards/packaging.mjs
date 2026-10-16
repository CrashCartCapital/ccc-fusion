/* FNXC:CccPlanningProof 2026-10-16-10:22: Exact source identity survives bundle helper renaming while the separate installed distribution manifest binds compiled bytes. Native installed seven-probe consumption remains a separate acceptance step. */
const COMMAND = Object.freeze({ packageFilter: "@runfusion/fusion", project: null, config: null, platform: "any", timeoutMs: 120_000,
  files: Object.freeze(["src/__tests__/ccc-confinement-build-identity.test.ts"]), needsPostgres: false });
export const TARGETED = Object.freeze([Object.freeze({ id: "packaging-confinement-binding", ...COMMAND, closure: "files", expectedNames: Object.freeze([]) })]);
export const OFFLINE = Object.freeze([Object.freeze({ id: "packaging-confinement-binding-names", ...COMMAND, closure: "names", expectedNames: Object.freeze([
  "confinement compiled profile binding > uses the same exact source identity across independently bundled entry graphs",
  "confinement compiled profile binding > changes identity for either exact source file and refuses an incomplete closure",
  "confinement compiled profile binding > executes each real packaging hook and the direct plugin with one identical source binding",
  "confinement compiled profile binding > changes the compiled profile for either input while preserving the other profile material",
  "confinement compiled profile binding > refuses a malformed compiled binding and refuses changed sources on rebuild",
]) })]);
