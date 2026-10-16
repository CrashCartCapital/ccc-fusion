/* FNXC:CccPlanningProofInventory 2026-10-16-09:55: RV exercises native PostgreSQL review charging, campaign fences and immutable J04 completion certificates with injectable, offline models. */
const suite = "campaign review port and proof certificate (RV, PostgreSQL)";
const names = [
  "uses candidate snapshots and settled PostgreSQL results while charging only review_proof",
  "refuses missing settled proof evidence before publishing or reserving a review",
  "refuses runtime drift before any review reservation",
  "parks rejection with the exact permanent code and never runs a successor or claims coding repair",
  "publishes one deterministic immutable G8 certificate and validates the accepted native closure",
  "seals explicit operator answers for G7 and G8 at revision 2 and preserves native certificate acceptance",
  "seals explicit operator answers for G7 and G8 at revision 3 and preserves native certificate acceptance",
  "refuses an accepted anchor with no certificate and a pending control before review dispatch",
  "refuses G8 without accepted task reviews and emits no certificate",
  "bounds the final review with the shared watchdog and awaits session closure before returning",
  "leaves unlinked handlers unchanged and wires the native proof handler composition seam",
];
const base = Object.freeze({ packageFilter: "@fusion/engine", project: "engine-default", config: null,
  files: Object.freeze(["src/__tests__/ccc-planning-review-port.real-pg.test.ts"]), platform: "any",
  needsPostgres: true, timeoutMs: 120_000 });
const core = Object.freeze({ packageFilter: "@fusion/core", project: null, config: null,
  files: Object.freeze(["src/__tests__/ccc-planning-artifacts.test.ts"]), platform: "any", needsPostgres: false, timeoutMs: 120_000 });
export const TARGETED = Object.freeze([
  Object.freeze({ ...base, id: "rv-campaign-review-certificate", closure: "files", expectedNames: Object.freeze([]) }),
  Object.freeze({ ...core, id: "rv-certificate-kind", closure: "files", expectedNames: Object.freeze([]) }),
]);
export const OFFLINE = Object.freeze([
  Object.freeze({ ...base, id: "rv-campaign-review-certificate-names", closure: "names", expectedNames: Object.freeze(names.map((name) => `${suite} > ${name}`)) }),
  Object.freeze({ ...core, id: "rv-certificate-kind-name", closure: "names", expectedNames: Object.freeze([
    "artifact keys > admits the immutable J04 proof certificate only at G8",
    "artifact keys > decodes a hyphenated stage from the right",
    "artifact keys > encodes with zero padding and round-trips every stage",
    "artifact keys > fits the longest legal key in 51 characters",
    "artifact keys > refuses malformed keys on decode",
    "artifact keys > refuses illegal slots on encode",
    "stage kinds > matches the frozen table in CONTRACT-v2 section 2.4",
    "artifact content > stores JSON as canonical text and digests those UTF-8 bytes",
    "artifact content > keeps text bytes exact, including a byte-order mark, so the digest equals the raw-bytes digest",
    "artifact content > refuses invalid UTF-8 and NUL as NOT_UTF8, and oversize content as TOO_LARGE",
    "artifact content > refuses JSON content canonical JSON cannot encode as ENVELOPE_INVALID",
    "identity and closure digests > digests the envelope without fence, publishedAt or identityDigest",
    "identity and closure digests > treats an absent optional producer field like an undefined one",
    "identity and closure digests > refuses an envelope canonical JSON cannot encode as ENVELOPE_INVALID",
    "identity and closure digests > digests a closure as its sorted unique refs",
    "identity and closure digests > refuses a closure ref canonical JSON cannot encode as ENVELOPE_INVALID, and a key seen with and without a digest as a mismatch",
  ]) }),
]);
