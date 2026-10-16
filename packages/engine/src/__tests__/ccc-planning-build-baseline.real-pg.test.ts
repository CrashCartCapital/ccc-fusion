import { execFile as exec } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { canonicalCccPrdJson, cccPlanningBaselineBranchRef, computeCccPlanningClosureDigest, drizzleSql as sql,
  getCccPlanningRunForTask, listCccPlanningArtifacts, publishCccPlanningArtifact, type CccPlanningArtifactKind,
  type CccPlanningArtifactRef, type CccPlanningSpecReadyV1, type CccPlanningVerifierBundleV1,
  type CccPlanningWorkItemFence } from "@fusion/core";
import { createSharedPgTaskStoreTestHarness, pgDescribe } from "../../../core/src/__test-utils__/pg-test-harness.js";
import { cccPlanningRuns } from "../../../core/src/postgres/schema/ccc-planning.js";
import { ensureCccPlanningBuildBaseline } from "../ccc-planning/build-baseline.js";
import { createCccPlanningArtifactPort } from "../ccc-planning/ports.js";
import { assembleCccPlanningSpecReady, readCccPlanningSpecReady, verifyCccPlanningSpecReadyClosure } from "../ccc-planning/spec-ready.js";
import { prepareCccPlanningVerifier } from "../ccc-planning/verifier-prep.js";
import * as gitModule from "../ccc-planning/verifier-baseline-recipe.js";

const execFile = promisify(exec);
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const POLICY = { promptVersion: "none", promptDigest: "none", toolPolicyVersion: "none", toolPolicyDigest: "none" } as const;
const SUITE = "ccc planning Build baseline (PostgreSQL)";
pgDescribe(SUITE, () => {
  const h = createSharedPgTaskStoreTestHarness({ prefix: "fusion_ccc_planning_vp" });
  beforeAll(h.beforeAll); beforeEach(h.beforeEach); afterAll(h.afterAll); afterEach(() => vi.restoreAllMocks());
  async function git(root: string, ...args: string[]) { return (await execFile("git", ["-c", "core.fsmonitor=false", ...args], { cwd: root })).stdout.trim(); }
  async function fixture(options: { rejectedAdjudication?: boolean } = {}) {
    const root = await realpath(await mkdtemp(join(h.rootDir(), "vp-target-")));
    await git(root, "init", "--initial-branch=main"); await mkdir(join(root, "src"), { recursive: true });
    await writeFile(join(root, "src/answer.mjs"), "export const answer = 1;\n"); await git(root, "add", "src/answer.mjs");
    await git(root, "-c", "user.name=VP fixture", "-c", "user.email=vp@example.invalid", "commit", "-m", "B0");
    const b0 = await git(root, "rev-parse", "HEAD");
    const projectId = h.layer().projectId || "__legacy_unscoped__";
    const runId = `ccc-plan:${sha(root).slice(0, 24)}`; const taskId = "VP-PLAN"; const now = new Date().toISOString();
    const deadline = new Date(Date.now() + 3_600_000).toISOString();
    const receipt = { target: { repositoryRealpath: root, baseCommit: b0, admittedFusionPaths: ["Taskfile.yml", "proof/**"] }, expiresAt: deadline };
    await h.layer().db.execute(sql`INSERT INTO project.tasks (project_id, id, description, "column", created_at, updated_at)
      VALUES (${projectId}, ${taskId}, 'VP fixture', 'todo', ${now}, ${now})`);
    await h.layer().db.insert(cccPlanningRuns).values({ projectId, runId, planningTaskId: taskId, mode: "build", budgetProfile: "standard", roleProfile: "full-v2",
      policyVersion: "ccc-planning.budget-policy.v1", policyDigest: sha("policy"), requestDigest: sha("request"), requestBytes: 7,
      targetRepository: root, admittedBase: b0, grantDigest: sha("grant"), authorityReceiptSha256: sha(canonicalCccPrdJson(receipt)),
      authorityReceiptJson: canonicalCccPrdJson(receipt), runtimeDistManifestSha256: sha("runtime"), state: "admitted", deadlineAt: deadline,
      planningAllocation: 1536, implementationAllocation: 3072, reviewProofAllocation: 512, researchFetchAllocation: 5,
      researchBytesAllocation: 1_048_576, createdAt: now, updatedAt: now });
    const fence: CccPlanningWorkItemFence = { kind: "planning", workItemId: "VP-WORK", runId, attempt: 1, leaseOwner: "vp-host", originTaskId: taskId };
    await h.layer().db.execute(sql`INSERT INTO project.workflow_work_items
      (project_id,id,run_id,task_id,node_id,kind,state,attempt,lease_owner,lease_expires_at,created_at,updated_at)
      VALUES (${projectId}, ${fence.workItemId}, ${runId}, ${taskId}, 'import', 'task', 'running', 1, ${fence.leaseOwner}, ${deadline}, ${now}, ${now})`);
    const publish = async (stageId: "admission" | "intent" | "spec" | "plan" | "verifier" | "review" | "specready", slot: string,
      kind: CccPlanningArtifactKind, value: unknown, inputs: readonly CccPlanningArtifactRef[] = []) => {
      const record = await publishCccPlanningArtifact(h.layer(), { planningTaskId: taskId, runId,
        slot: { runRevision: 1, stageId, slot, version: 1 }, kind, contentSchema: `ccc-planning.${kind.replaceAll("_", "-")}.v1`,
        content: { type: "json", value }, inputs, producer: { kind: "controller", roleId: "controller", instanceId: `${runId}:${slot}` },
        policy: POLICY, status: "complete", fence: stageId === "admission" ? { kind: "admission" } :
          { kind: "work_item_lease", workItemId: fence.workItemId, runId, attempt: 1, leaseOwner: fence.leaseOwner } });
      return { artifactKey: record.key, digest: record.envelope.outputDigest };
    };
    const originalRequest = await publish("admission", "request", "original_request", { request: "answer 42" });
    const source = [originalRequest];
    const verifierBundle: CccPlanningVerifierBundleV1 = { schema: "ccc-planning.verifier-bundle.v1", files: [
      { path: "Taskfile.yml", mode: "100644", content: "version: '3'\ntasks:\n  verify:answer:\n    cmds: ['node proof/answer.mjs src/answer.mjs']\n" },
      { path: "proof/answer.mjs", mode: "100644", content: "import test from 'node:test'; import assert from 'node:assert/strict'; test('answer', async () => { const m = await import('../src/answer.mjs'); assert.equal(m.answer, 42, '[REQ-answer]'); });\n" },
    ], proofs: [{ id: "answer", requirementIds: ["REQ-answer"], files: ["proof/answer.mjs"], taskfileTask: "verify:answer" }],
    controls: [{ id: "wrong", requirementId: "REQ-answer", files: [{ path: "src/answer.mjs", content: "export const answer = 0;" }] }] };
    const reviewed = { originalRequest,
      acceptanceCases: await publish("intent", "cases", "acceptance_cases", { cases: [] }, source),
      requirementMap: await publish("spec", "map", "requirement_map", { requirements: [] }, source),
      finalPrd: await publish("spec", "prd", "final_prd", { text: "PRD" }, source),
      technicalAnnex: await publish("spec", "annex", "technical_annex", { text: "annex" }, source),
      taskPlan: await publish("plan", "tasks", "task_plan", { tasks: [] }, source),
      routingPlan: await publish("plan", "routes", "routing_plan", { routes: [] }, source),
      verifierBundle: await publish("verifier", "bundle", "verifier_bundle", verifierBundle, source),
      oracleAudit: await publish("verifier", "audit", "verifier_audit", { kind: "pass" }, source),
    };
    const finalAdjudication = await publish("review", "adjudication", "adjudication", { schema: "ccc-planning.adjudication.v1", epoch: 1,
      candidate: Object.values(reviewed), reviews: [reviewed.oracleAudit], objections: [], blockingFindings: 0,
      verdict: options.rejectedAdjudication ? "repair" : "approve",
      approved: options.rejectedAdjudication ? null : { finalPrd: reviewed.finalPrd, technicalAnnex: reviewed.technicalAnnex, taskPlan: reviewed.taskPlan } }, Object.values(reviewed));
    const completeReviewed = { ...reviewed, finalAdjudication }; const closure = Object.values(completeReviewed);
    const prepared = await prepareCccPlanningVerifier({ targetRoot: root, b0, verifierBundle });
    const value = assembleCccPlanningSpecReady({ runId, runRevision: 1, mode: "build", target: { projectId, repositoryPath: root, admittedBase: b0 },
      closure, reviewed: completeReviewed, gates: (["G0", "G1", "G2", "G3", "G4", "G5"] as const).map((gate) => ({ gate, verdict: "pass", evidence: closure,
        inputClosureDigest: computeCccPlanningClosureDigest(closure) })), verifierBaseline: prepared.verifierBaseline,
      preparationCompile: { targetKind: "disposable_clone", packetHash: sha("packet"), sidecarHash: sha("sidecar"), bundleHash: sha("bundle"), toolchainDigest: sha("tools"), diagnostics: [] },
      graphAdmission: { graphDigest: sha("graph"), diagnostics: [] }, spend: { planningCallsIssued: 1, planningAllocation: 1536, implementationReserved: 0, reviewProofReserved: 0 } });
    await prepared.dispose(); const specReady = await publish("specready", "ready", "spec_ready", value, closure);
    for (const state of ["running", "spec_ready", "importing"]) await h.layer().db.execute(sql`UPDATE project.ccc_planning_runs SET state = ${state} WHERE project_id = ${projectId} AND run_id = ${runId}`);
    const run = (await getCccPlanningRunForTask(h.layer(), taskId))!;
    return { root, b0, run, fence, specReady, value, verifierBundle, input: { layer: h.layer(), run, fence, specReady, targetRoot: root } };
  }
  it("records one immutable transition before any Git mutation and replays after afterRecord crashes", async () => {
    const f = await fixture();
    for (let attempt = 0; attempt < 2; attempt++) await expect(ensureCccPlanningBuildBaseline({ ...f.input,
      hooks: { afterRecord: async () => { throw new Error("simulated crash after record"); } } })).rejects.toThrow("simulated crash after record");
    const transitions = (await listCccPlanningArtifacts(h.layer(), f.run.planningTaskId)).filter((record) => record.envelope.kind === "build_transition");
    expect(transitions).toHaveLength(1); expect(await git(f.root, "rev-parse", "HEAD")).toBe(f.b0);
    expect(await git(f.root, "for-each-ref", "refs/heads/fusion/")).toBe("");
  });
  it("recreates objects and creates the pinned ref once while retaining the native checkout gate unverified", async () => {
    const f = await fixture(); const native = gitModule.runCccPlanningGit;
    const calls = vi.spyOn(gitModule, "runCccPlanningGit").mockImplementation(async (root, args, data, identity) => {
      if (args[0] === "checkout") throw new Error("native checkout proof remains gated");
      return native(root, args, data, identity);
    });
    for (let attempt = 0; attempt < 2; attempt++) await expect(ensureCccPlanningBuildBaseline(f.input)).rejects.toThrow("native checkout proof remains gated");
    expect(calls.mock.calls.filter(([, args]) => args[0] === "update-ref")).toHaveLength(1);
    expect(await git(f.root, "rev-parse", cccPlanningBaselineBranchRef(f.run.runId, 1))).toBe(f.value.verifierBaseline.predictedCommitOid);
    expect(await git(f.root, "rev-parse", "refs/heads/main")).toBe(f.b0); expect(await git(f.root, "rev-parse", "HEAD")).toBe(f.b0);
    expect(await git(f.root, "status", "--porcelain")).toBe("");
    expect((await listCccPlanningArtifacts(h.layer(), f.run.planningTaskId)).filter((record) => record.envelope.kind === "build_transition")).toHaveLength(1);
  });
  it("refuses dirty targets and a changed reviewed closure", async () => {
    const f = await fixture(); await writeFile(join(f.root, "unexpected.txt"), "dirty");
    await expect(ensureCccPlanningBuildBaseline(f.input)).rejects.toMatchObject({ code: "CCC_PLANNING_BUILD_BASELINE_MISMATCH" });
    expect(await git(f.root, "for-each-ref", "refs/heads/fusion/")).toBe("");
    const artifacts = createCccPlanningArtifactPort(h.layer());
    const forged = { ...f.value, closureDigest: sha("changed") } as CccPlanningSpecReadyV1;
    await expect(verifyCccPlanningSpecReadyClosure({ run: f.run, value: forged, artifacts }))
      .rejects.toMatchObject({ code: "CCC_PLANNING_REVIEWED_BYTES_DRIFT" });
    await expect(readCccPlanningSpecReady({ run: f.run, specReady: { ...f.specReady, digest: sha(canonicalCccPrdJson(forged)) }, artifacts }))
      .rejects.toMatchObject({ code: "CCC_PLANNING_ARTIFACT_DIGEST_MISMATCH" });
  });
  it("refuses an existing baseline ref at another commit without moving it", async () => {
    const f = await fixture(); const branch = cccPlanningBaselineBranchRef(f.run.runId, 1);
    await git(f.root, "update-ref", branch, f.b0, "");
    await expect(ensureCccPlanningBuildBaseline(f.input)).rejects.toMatchObject({ code: "CCC_PLANNING_BUILD_BASELINE_MISMATCH" });
    expect(await git(f.root, "rev-parse", branch)).toBe(f.b0);
    expect((await listCccPlanningArtifacts(h.layer(), f.run.planningTaskId)).filter((record) => record.envelope.kind === "build_transition")).toHaveLength(0);
  });
  it("refuses a non-approved adjudication before Build effects", async () => {
    const f = await fixture({ rejectedAdjudication: true });
    await expect(ensureCccPlanningBuildBaseline(f.input)).rejects.toMatchObject({ code: "CCC_PLANNING_REVIEWED_BYTES_DRIFT" });
    expect(await git(f.root, "for-each-ref", "refs/heads/fusion/")).toBe("");
  });
  it("refuses changed gate evidence against the native reviewed closure", async () => {
    const f = await fixture();
    const artifacts = createCccPlanningArtifactPort(h.layer());
    const ready = { ...f.value, gates: f.value.gates.map((gate) => ({ ...gate, inputClosureDigest: sha("changed gate") })) };
    await expect(verifyCccPlanningSpecReadyClosure({ run: f.run, value: ready, artifacts }))
      .rejects.toMatchObject({ code: "CCC_PLANNING_REVIEWED_BYTES_DRIFT" });
  });
});
