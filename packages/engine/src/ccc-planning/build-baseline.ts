import { createHash } from "node:crypto";
import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { cccPlanningBaselineBranchRef, drizzleSql as sql, publishCccPlanningArtifact,
  readCccPlanningArtifact, type AsyncDataLayer, type DbTransaction, type CccPlanningArtifactRef,
  type CccPlanningBuildTransitionV1, type CccPlanningRunCustody, type CccPlanningVerifierBundleV1,
  type CccPlanningWorkItemFence } from "@fusion/core";
import { createCccPlanningArtifactPort } from "./ports.js";
import { readCccPlanningSpecReady } from "./spec-ready.js";
import { applyCccPlanningVerifierBaselineRecipe, cccPlanningBaselineMismatch, runCccPlanningGit } from "./verifier-baseline-recipe.js";

type Input = Readonly<{ layer: AsyncDataLayer; run: CccPlanningRunCustody;
  specReady: CccPlanningArtifactRef; targetRoot: string; fence: CccPlanningWorkItemFence;
  hooks?: Readonly<{ afterRecord?: () => Promise<void> }> }>;
const POLICY = { promptVersion: "none", promptDigest: "none", toolPolicyVersion: "none", toolPolicyDigest: "none" } as const;
type Anchor = { target_repository: string; admitted_base: string; authority_receipt_json: string; authority_receipt_sha256: string;
  runtime_dist_manifest_sha256: string; mode: string; revision: number; state: string; now: string };

async function authorize(tx: DbTransaction, i: Input, b0: string, files: readonly { path: string }[]): Promise<void> {
  if (i.fence.kind !== "planning" || i.fence.runId !== i.run.runId || i.fence.originTaskId !== i.run.planningTaskId)
    cccPlanningBaselineMismatch("baseline effect requires this run's planning fence");
  const rows = await tx.execute(sql`SELECT r.target_repository, r.admitted_base, r.authority_receipt_json, r.authority_receipt_sha256,
    r.runtime_dist_manifest_sha256, r.mode, r.revision, r.state, clock_timestamp()::text AS now
    FROM project.ccc_planning_runs r JOIN project.workflow_work_items w ON w.project_id = r.project_id AND w.task_id = r.planning_task_id
    WHERE r.project_id = ${i.run.projectId} AND r.run_id = ${i.run.runId} AND r.planning_task_id = ${i.run.planningTaskId}
      AND r.control_request IS NULL AND r.deadline_at::timestamptz > clock_timestamp()
      AND w.id = ${i.fence.workItemId} AND w.run_id = ${i.run.runId} AND w.state = 'running'
      AND w.attempt = ${i.fence.attempt} AND w.lease_owner = ${i.fence.leaseOwner} AND w.lease_expires_at::timestamptz > clock_timestamp()
    FOR UPDATE OF r, w`) as unknown as Anchor[];
  const row = rows[0];
  if (rows.length !== 1 || !row || row.mode !== "build" || row.state !== "importing" || row.revision !== i.run.revision
    || row.target_repository !== i.targetRoot || row.admitted_base !== b0 || row.runtime_dist_manifest_sha256 !== i.run.runtimeDistManifestSha256)
    cccPlanningBaselineMismatch("baseline effect has stale custody, target, runtime, control or lease");
  let receipt: { target?: { repositoryRealpath?: string; baseCommit?: string; admittedFusionPaths?: string[] }; expiresAt?: string };
  try { receipt = JSON.parse(row.authority_receipt_json); } catch { return cccPlanningBaselineMismatch("consumed baseline authority is not JSON"); }
  if (createHash("sha256").update(row.authority_receipt_json).digest("hex") !== row.authority_receipt_sha256
    || receipt.target?.repositoryRealpath !== i.targetRoot || receipt.target.baseCommit !== b0
    || !receipt.expiresAt || Date.parse(receipt.expiresAt) <= Date.parse(row.now) || !Array.isArray(receipt.target.admittedFusionPaths)
    || files.some((file) => !receipt.target!.admittedFusionPaths!.some((pattern) => pattern.endsWith("/**")
      ? file.path.startsWith(pattern.slice(0, -2)) && file.path.length > pattern.length - 2 : file.path === pattern)))
    cccPlanningBaselineMismatch("baseline files or target fall outside the consumed, unexpired authority");
}

async function targetState(targetRoot: string, b0: string, b1: string, branchRef: string): Promise<{ atBaseline: boolean; ref: string }> {
  if (await realpath(targetRoot) !== targetRoot || await realpath(join(targetRoot, ".git")) !== join(targetRoot, ".git")
    || await realpath(join(targetRoot, ".git/HEAD")) !== join(targetRoot, ".git/HEAD")) cccPlanningBaselineMismatch("target Git directory escaped its admitted root");
  try { await realpath(join(targetRoot, ".git/commondir")); cccPlanningBaselineMismatch("target uses an external common Git directory"); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  const git = async (args: readonly string[]) => (await runCccPlanningGit(targetRoot, args)).toString().trim();
  if (await git(["status", "--porcelain", "--untracked-files=all"]) !== "") cccPlanningBaselineMismatch("target worktree is dirty");
  if (await git(["rev-parse", "refs/heads/main"]) !== b0) cccPlanningBaselineMismatch("target main moved off admitted B0");
  const head = await git(["rev-parse", "HEAD"]); const symbolic = await git(["rev-parse", "--symbolic-full-name", "HEAD"]);
  const atBaseline = head === b1 && symbolic === branchRef;
  if (!atBaseline && (head !== b0 || symbolic !== "refs/heads/main")) cccPlanningBaselineMismatch("target HEAD is neither admitted main nor the pinned baseline");
  const ref = await git(["for-each-ref", "--format=%(objectname)", branchRef]);
  if (ref !== "" && ref !== b1) cccPlanningBaselineMismatch("baseline ref already names another commit");
  return { atBaseline, ref };
}

/** FNXC:CccPlanningBuildBaseline 2026-10-16-09:25: Publish before Git effects; replay exact immutable bytes, create refs only when absent, hold native custody during bounded effects and never move main. */
export async function ensureCccPlanningBuildBaseline(i: Input): Promise<Readonly<{ b1: string; branchRef: string; replayed: boolean }>> {
  const spec = await readCccPlanningSpecReady({ run: i.run, specReady: i.specReady, artifacts: createCccPlanningArtifactPort(i.layer) });
  if (i.run.mode !== "build" || spec.target.repositoryPath !== i.targetRoot) cccPlanningBaselineMismatch("Build target differs from the reviewed target");
  const verifier = await readCccPlanningArtifact(i.layer, i.run.planningTaskId, spec.reviewed.verifierBundle.artifactKey, { expectedDigest: spec.reviewed.verifierBundle.digest });
  if (!verifier || verifier.record.envelope.kind !== "verifier_bundle" || verifier.record.envelope.status !== "complete") cccPlanningBaselineMismatch("reviewed verifier bundle is missing");
  const bundle = JSON.parse(verifier.text) as CccPlanningVerifierBundleV1;
  const b1 = spec.verifierBaseline.predictedCommitOid; const branchRef = cccPlanningBaselineBranchRef(i.run.runId, i.run.revision);
  await i.layer.transactionImmediate((tx) => authorize(tx, i, spec.target.admittedBase, spec.verifierBaseline.files));
  await targetState(i.targetRoot, spec.target.admittedBase, b1, branchRef);
  const transition: CccPlanningBuildTransitionV1 = { schema: "ccc-planning.build-transition.v1", b0: spec.target.admittedBase,
    predictedCommitOid: b1, branchRef, verifierBundle: spec.reviewed.verifierBundle, specReady: i.specReady };
  const record = await publishCccPlanningArtifact(i.layer, { planningTaskId: i.run.planningTaskId, runId: i.run.runId,
    slot: { runRevision: i.run.revision, stageId: "import", slot: "baseline", version: 1 }, kind: "build_transition",
    contentSchema: transition.schema, content: { type: "json", value: transition }, inputs: [i.specReady, spec.reviewed.verifierBundle],
    producer: { kind: "controller", roleId: "controller", instanceId: `${i.run.runId}:r${i.run.revision}:baseline` },
    policy: POLICY, status: "complete", fence: { kind: "work_item_lease", workItemId: i.fence.workItemId, runId: i.fence.runId,
      attempt: i.fence.attempt, leaseOwner: i.fence.leaseOwner } });
  await i.hooks?.afterRecord?.();
  return i.layer.transactionImmediate(async (tx) => {
    await authorize(tx, i, spec.target.admittedBase, spec.verifierBaseline.files);
    const state = await targetState(i.targetRoot, spec.target.admittedBase, b1, branchRef);
    if (state.atBaseline) return { b1, branchRef, replayed: true };
    await applyCccPlanningVerifierBaselineRecipe({ repositoryRoot: i.targetRoot, verifierBundle: bundle, recipe: spec.verifierBaseline });
    if (state.ref === "") await runCccPlanningGit(i.targetRoot, ["update-ref", branchRef, b1, ""]);
    await targetState(i.targetRoot, spec.target.admittedBase, b1, branchRef);
    await runCccPlanningGit(i.targetRoot, ["checkout", "--no-guess", branchRef.slice("refs/heads/".length)]);
    const final = await targetState(i.targetRoot, spec.target.admittedBase, b1, branchRef);
    if (!final.atBaseline) cccPlanningBaselineMismatch("checkout did not produce the exact reviewed baseline");
    return { b1, branchRef, replayed: record.replayed };
  });
}
