/*
FNXC:CccPlanningProofInventory 2026-10-16-09:30:
VP owns deterministic verifier preparation, native sandbox G5 and immutable spec-ready/Build transition proofs.
The PostgreSQL fixture is fresh and owned by the canonical proof runner. Native checkout remains UNVERIFIED:
the ref-boundary case explicitly intercepts checkout after a prior exit-126 host gate and never substitutes
another Git operation. A passing inventory proves the named boundary, not completed checkout or live acceptance.
*/
const preparation = "ccc planning verifier preparation";
const oracle = "ccc planning G5 oracle gate";
const baseline = "ccc planning Build baseline (PostgreSQL)";
const groups = [
  { id: "vp-verifier-preparation", platform: "any", needsPostgres: false,
    file: "src/__tests__/ccc-planning-verifier-prep.real-git.test.ts", names: [
      `${preparation} > recreates identical B1 twice in isolated repositories without touching the admitted target`,
      `${preparation} > changes B1 when a verifier byte changes and refuses a mismatched replay before creating a ref`,
      `${preparation} > refuses directory spelling collisions within the verifier and against the B0 tree`,
      `${preparation} > refuses a B0 tree containing denied environment files before copying its contents`,
      `${preparation} > seals the reviewed closure and changes its digest when any reviewed input changes`,
    ] },
  { id: "vp-oracle-gate", platform: "darwin", needsPostgres: false,
    file: "src/__tests__/ccc-planning-oracle-gate.darwin.test.ts", names: [
      `${oracle} > blocks unavailable sandbox readiness before calling a runner`,
      `${oracle} > qualifies tagged B0 and defective-control failures through the native sandbox`,
      `${oracle} > rejects syntax errors, missing module imports and zero tests as setup failures`,
      `${oracle} > rejects a verifier that accepts B0 or a defective control`,
      `${oracle} > rejects an untagged assertion on B0 and on a defective control`,
      `${oracle} > does not count a printed requirement tag as a tagged failed assertion`,
      `${oracle} > refuses omitted controls and altered on-disk verifier bytes`,
      `${oracle} > refuses a control replacing a verifier directory as an untagged control failure`,
      `${oracle} > refuses an already aborted oracle before readiness or native spawn`,
      `${oracle} > refuses a pre-aborted semantic proof before any native spawn`,
      `${oracle} > refuses pre-aborted preparation Git before spawning a child`,
      `${oracle} > cancels a native sleeper within two seconds and awaits its exit before returning`,
      `${oracle} > never starts a control or reports pass after abort during a completed probe`,
    ] },
  { id: "vp-build-baseline", platform: "any", needsPostgres: true,
    file: "src/__tests__/ccc-planning-build-baseline.real-pg.test.ts", names: [
      `${baseline} > records one immutable transition before any Git mutation and replays after afterRecord crashes`,
      `${baseline} > recreates objects and creates the pinned ref once while retaining the native checkout gate unverified`,
      `${baseline} > refuses dirty targets and a changed reviewed closure`,
      `${baseline} > refuses an existing baseline ref at another commit without moving it`,
      `${baseline} > refuses a non-approved adjudication before Build effects`,
      `${baseline} > refuses changed gate evidence against the native reviewed closure`,
    ] },
];
const command = (group) => ({ packageFilter: "@fusion/engine", project: "engine-default", config: null,
  files: Object.freeze([group.file]), platform: group.platform, needsPostgres: group.needsPostgres, timeoutMs: 120_000 });
export const TARGETED = Object.freeze(groups.map((group) => Object.freeze({ ...command(group), id: group.id,
  closure: "files", expectedNames: Object.freeze([]) })));
export const OFFLINE = Object.freeze(groups.map((group) => Object.freeze({ ...command(group), id: `${group.id}-names`,
  closure: "names", expectedNames: Object.freeze(group.names) })));
