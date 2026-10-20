/* FNXC:CccPlanningProof 2026-10-16-09:29: ST1 runs the real native planning ledger and immutable artifact publisher on a fresh database of the owned PostgreSQL fixture. Model sessions and HTTPS byte transport are injected; no provider or public network effect occurs. The exact name closure refuses missing, extra or skipped proof. */
const BASE = Object.freeze({
  packageFilter: "@fusion/engine", project: "engine-default", config: null,
  files: Object.freeze(["src/__tests__/ccc-planning-stages-front.real-pg.test.ts"]),
  platform: "any", needsPostgres: true, timeoutMs: 120_000,
});
const TITLES = Object.freeze([
  "ST1 clean script publishes all front artifacts and replay reserves no new calls",
  "ST1 ambiguous intent parks on a durable question and does not skip it on replay",
  "ST1 refuses unbound decision context from a custom session on publication and replay",
  "ST1 research refuses a public URL without a stored citation",
  "ST1 designers run concurrently with separate sealed inputs",
  "ST1 both infeasible designs reject without admitting reviews",
  "ST1 design rejection publishes objections in the review stage with only its design",
  "ST1 preflight failure delegates the trusted native runner and preserves its block",
  "ST1 a completed receipt cannot replay when its preflight spend disagrees with PostgreSQL",
  "ST1 an acceptance review over different inputs cannot complete intent",
  "ST1 partial intent after an answer runs the assessor and independent critic",
  "ST1 answered intent accepts a new answer quote and seals the answer for its independent critic",
  "ST1 answered intent refuses controller labels and answer metadata as operator quotes",
  "ST1 source verification checks exact fetched bytes and grant counters without a network fetch",
  "ST1 source verification refuses a fabricated quote before any design is admitted",
  "ST1 failed preflight preserves native spend and audit evidence",
  "ST1 completed research evidence cannot replay with a different acceptance packet",
  "ST1 public citation bytes must match their own recorded digest",
  "ST1 a failed parallel designer waits for its sibling session to dispose before returning",
  "ST1 native research tools publish exact citations and refuse the ninth fetch before I/O",
  "ST1 incomplete acceptance and design critic artifacts never count as completed stages",
  "ST1 objection identity distinguishes new candidate keys even when their output bytes match",
]);
export const TARGETED = Object.freeze([Object.freeze({ ...BASE, id: "st1-front-stages", closure: "files", expectedNames: Object.freeze([]) })]);
export const OFFLINE = Object.freeze([Object.freeze({ ...BASE, id: "st1-front-stages-names", closure: "names",
  expectedNames: Object.freeze(TITLES.map((title) => `front planning stages (ST1, PostgreSQL) > ${title}`)),
})]);
