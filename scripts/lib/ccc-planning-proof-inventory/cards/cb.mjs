/* FNXC:CccPlanningProof 2026-10-16-10:22: J03 linked controls must await owned process settlement and preserve native authority parks. These component tests do not constitute installed or live proof. */
const ENGINE = Object.freeze({ packageFilter: "@fusion/engine", project: "engine-default", config: null, platform: "any", timeoutMs: 120_000 });
const PG_FILES = Object.freeze(["src/__tests__/ccc-planning-build-control.real-pg.test.ts"]);
const CONTROL_FILES = Object.freeze(["src/__tests__/ccc-campaign-operator-control.test.ts"]);
const PG_NAMES = Object.freeze([
  "J03 linked planning build controls (PostgreSQL) > J03 a leased build pause awaits the owning stop and durable held state",
  "J03 linked planning build controls (PostgreSQL) > J03 unleased controls preserve the native item attempt and effect identity across duplicate pause and resume",
  "J03 linked planning build controls (PostgreSQL) > J03 a missing same-store owner leaves a durable pending pause rather than claiming children stopped",
  "J03 linked planning build controls (PostgreSQL) > J03 an owner acknowledgment without durable closure is refused and the pending request survives",
  "J03 linked planning build controls (PostgreSQL) > J03 a restarted applier applies the recorded pause without another audit request and resumes importing",
  "J03 linked planning build controls (PostgreSQL) > J03 pauses and resumes an approval-parked run while preserving its authority requirement",
  "J03 linked planning build controls (PostgreSQL) > J03 terminal success honors a pending pause and resume checks acceptance without requeueing completed work",
  "J03 linked planning build controls (PostgreSQL) > J03 restarted control drain recovers a succeeded item with an unapplied pause",
  "J03 linked planning build controls (PostgreSQL) > J03 a newer cancel wins a pending pause racing native success without acknowledging the stale sequence",
  "J03 linked planning build controls (PostgreSQL) > J03 a pause call preserves its recorded sequence when cancel arrives before the applier first reads the run",
  "J03 linked planning build controls (PostgreSQL) > J03 pending control drain continues independent runs after one owner fails",
]);
export const TARGETED = Object.freeze([
  Object.freeze({ id: "cb-build-controls", ...ENGINE, needsPostgres: true, files: PG_FILES, closure: "files", expectedNames: Object.freeze([]) }),
  Object.freeze({ id: "cb-native-operator-controls", ...ENGINE, needsPostgres: false, files: CONTROL_FILES, closure: "files", expectedNames: Object.freeze([]) }),
]);
export const OFFLINE = Object.freeze([
  Object.freeze({ id: "cb-build-control-names", ...ENGINE, needsPostgres: true, files: PG_FILES, closure: "names", expectedNames: PG_NAMES }),
  Object.freeze({ id: "cb-native-approval-park-name", ...ENGINE, needsPostgres: false, files: CONTROL_FILES, closure: "names", expectedNames: Object.freeze([
  "CCC campaign operator lifecycle controls > [PRD:Slice3] closes unopened claimed sealed members only after stop is durable",
  "CCC campaign operator lifecycle controls > [PRD:Slice3] preserves a sealed child that already has a durable reservation",
  "CCC campaign operator lifecycle controls > [PRD:Slice3] refuses to report clean closure when the sealed parent did not settle",
  "CCC campaign operator lifecycle controls > [PRD:Slice3] reports a typed cancelled safe state when unknown-effect closure refuses",
  "CCC campaign operator lifecycle controls > [PRD:Slice3] leaves legacy per-task approval stop behavior unchanged",
  "CCC campaign operator lifecycle controls > binds confirmations to exact persisted status and describes only safe controls",
  "CCC campaign operator lifecycle controls > allows an imported attempt-zero work item to pause before first dispatch",
  "CCC campaign operator lifecycle controls > parks an unleased campaign before pausing every imported task",
  "CCC campaign operator lifecycle controls > J03 pauses an exact live-approval park without approving execution and still refuses unrelated manual holds",
  "CCC campaign operator lifecycle controls > unpauses tasks before making a held campaign runnable",
  "CCC campaign operator lifecycle controls > stops an unleased uncertain campaign without claiming the effect was settled",
  "CCC campaign operator lifecycle controls > binds controls to provider-attempt state and preserves provider uncertainty on stop",
  "CCC campaign operator lifecycle controls > refuses pause, resume, or stop while runtime lease custody is live",
  "CCC campaign operator lifecycle controls > RED-L23-a: describes stop as allowed to close an already-failed campaign",
  "CCC campaign operator lifecycle controls > RED-L23-a: closes the campaign's import instead of cancelling an already-failed workflow",
  "CCC campaign operator lifecycle controls > RED-L23-a: also closes an already-cancelled campaign's import, not only a failed one",
  "CCC campaign operator lifecycle controls > RED-L23-a: refuses without PostgreSQL custody to close the import",
  "CCC campaign operator lifecycle controls > RED-L23-a: reports a failed import close instead of silently succeeding",
  "CCC campaign operator lifecycle controls > RED-review: refuses to close-out a failed campaign that still carries a live runtime lease"
]) }),
]);
