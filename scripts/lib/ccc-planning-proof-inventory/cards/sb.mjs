/* FNXC:CccSealedBootstrap 2026-10-16-10:50: Native offline Pi bootstrap proves no ambient auth/resource bootstrap, exact sealed model context, and all four controlled stream/completion paths. */
const COMMAND = Object.freeze({ packageFilter: "@fusion/engine", project: "engine-default", config: null,
  files: Object.freeze(["src/__tests__/ccc-policy-bootstrap.test.ts"]), platform: "any", needsPostgres: false, timeoutMs: 30_000 });
const NAMES = Object.freeze([
  "sealed CCC native bootstrap > never hydrates ambient auth, refreshes host catalogs, or resolves ambient keys",
  "sealed CCC native bootstrap > sends only the sealed prompt and exact tools through real native Pi while preserving terminal identity",
  "sealed CCC native bootstrap > keeps routing headers and receipt control on every native stream and completion method",
]);
export const TARGETED = Object.freeze([Object.freeze({ id: "sb-engine-bootstrap", ...COMMAND, closure: "files", expectedNames: Object.freeze([]) })]);
export const OFFLINE = Object.freeze([Object.freeze({ id: "sb-engine-bootstrap-names", ...COMMAND, closure: "names", expectedNames: NAMES })]);
