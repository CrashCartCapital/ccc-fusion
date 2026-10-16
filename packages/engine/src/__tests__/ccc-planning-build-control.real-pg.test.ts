import { createHash } from "node:crypto";
import { execFile as execFileCallback } from "node:child_process";
import { readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { drizzleSql as sql, importCccPrdBundle, inspectCccPlanningRun, inspectCccPrdProductStatus,
  recordCccPlanningBuildControl, CccPlanningRefusal, canonicalCccPrdJson, deepFreezeCccPlanningConstant } from "@fusion/core";
import { createAdmittedCccPrdImportTestProductFixture, createCccPrdImportTestProductExecutionPolicy } from "../../../core/src/__test-utils__/ccc-prd-import-fixture.js";
import { createSharedPgTaskStoreTestHarness, pgDescribe } from "../../../core/src/__test-utils__/pg-test-harness.js";
import { cccPlanningRuns } from "../../../core/src/postgres/schema/ccc-planning.js";
import { applyCccPlanningBuildControl, applyPendingCccPlanningBuildControl, applyPendingCccPlanningBuildControls } from "../ccc-planning/build-control.js";

const execFile = promisify(execFileCallback);
const sha = (s: string | Uint8Array) => createHash("sha256").update(s).digest("hex");
const PAUSED = "ccc-operator:campaign-paused";
pgDescribe("J03 linked planning build controls (PostgreSQL)", () => {
  const h = createSharedPgTaskStoreTestHarness({ prefix: "fusion_ccc_planning_j03" });
  beforeAll(h.beforeAll); beforeEach(h.beforeEach); afterEach(h.afterEach); afterAll(h.afterAll);
  const proofFiles = ["Taskfile.yml", ".ccc-prd-test-proof/verify.mjs", ".ccc-prd-test-proof/task-fixture.mjs", ".ccc-prd-test-proof/proof-host.mjs"];
  const witness = async () => ({ root: h.rootDir(), head: (await execFile("git", ["-C", h.rootDir(), "rev-parse", "HEAD"])).stdout.trim(),
    files: await Promise.all(proofFiles.map(async (path) => ({ path, sha256: sha(await readFile(join(h.rootDir(), path))),
      mode: (await stat(join(h.rootDir(), path))).mode & 0o777 }))) });
  let frozenWitness: Awaited<ReturnType<typeof witness>> | undefined;
  const admitted = new Map<string, Awaited<ReturnType<typeof createAdmittedCccPrdImportTestProductFixture>>>();
  /* FNXC:CccPlanningControlProof 2026-10-16-15:05: Reuse only immutable native proof admission for each distinct campaign key. PostgreSQL, imports, workflow identity and every control/race barrier remain fresh; changed repository inputs must fail before an import can touch the store. */
  async function admittedFixture(key: string) {
    const assertUnchanged = async () => {
      if (frozenWitness && canonicalCccPrdJson(await witness()) !== canonicalCccPrdJson(frozenWitness)) {
        throw new Error("J03 immutable repository fixture drift");
      }
    };
    await assertUnchanged();
    let value = admitted.get(key);
    if (!value) {
      value = deepFreezeCccPlanningConstant(await createAdmittedCccPrdImportTestProductFixture(h.rootDir(), key));
      if (!frozenWitness) frozenWitness = deepFreezeCccPlanningConstant(await witness());
      await assertUnchanged();
      admitted.set(key, value);
    }
    return value;
  }
  async function fixture(state: "building" | "importing" | "awaiting_execution_authority" = "building", suffix = "one") {
    const runId = `ccc-plan:${sha(`${h.rootDir()}:${suffix}`).slice(0, 24)}`;
    const key = `${runId}:r1`;
    const { bundle, semanticProofToolchainPaths } = await admittedFixture(key);
    const imported = await importCccPrdBundle({ bundle, semanticProofToolchainPaths,
      executionPolicy: createCccPrdImportTestProductExecutionPolicy(bundle), idempotencyKey: key,
      store: h.store(), layer: h.layer(), rootDir: h.rootDir() });
    const product = await inspectCccPrdProductStatus({ layer: h.layer(), rootDir: h.rootDir(), idempotencyKey: key });
    if (!product) throw new Error("fixture import missing");
    const taskId = `J03-PLAN-${suffix}`;
    const projectId = product.projectId; const now = new Date().toISOString(); const far = "2999-01-01T00:00:00.000Z";
    await h.adminDb().execute(sql`INSERT INTO project.tasks (project_id,id,description,"column",created_at,updated_at)
      VALUES (${projectId}, ${taskId}, 'J03 fixture', 'todo', ${now}, ${now})`);
    await h.adminDb().insert(cccPlanningRuns).values({ projectId, runId, planningTaskId: taskId, mode: "build", budgetProfile: "standard",
      roleProfile: "full-v2", policyVersion: "ccc-planning.budget-policy.v1", policyDigest: sha("policy"), requestDigest: sha("request"),
      requestBytes: 7, targetRepository: h.rootDir(), admittedBase: "b".repeat(40), grantDigest: sha("grant"), authorityReceiptSha256: sha(`receipt:${runId}`),
      authorityReceiptJson: "{}", runtimeDistManifestSha256: sha("runtime"), state: "admitted", deadlineAt: far,
      planningAllocation: 1536, implementationAllocation: 3072, reviewProofAllocation: 512, researchFetchAllocation: 5,
      researchBytesAllocation: 1048576, createdAt: now, updatedAt: now });
    for (const next of ["running", "spec_ready", "importing"]) await h.adminDb().execute(sql`UPDATE project.ccc_planning_runs
      SET state = ${next} WHERE run_id = ${runId}`);
    await h.adminDb().execute(sql`UPDATE project.ccc_planning_runs SET import_intent_digest = ${sha("intent")},
      import_idempotency_key = ${key}, import_id = ${imported.importId}, implementation_transferred = 64 WHERE run_id = ${runId}`);
    if (state === "building") await h.adminDb().execute(sql`UPDATE project.ccc_planning_runs SET state = 'building' WHERE run_id = ${runId}`);
    if (state === "awaiting_execution_authority") await h.adminDb().execute(sql`UPDATE project.ccc_planning_runs
      SET state = 'awaiting_execution_authority', state_code = 'CCC_PLANNING_AWAITING_EXECUTION_AUTHORITY' WHERE run_id = ${runId}`);
    return { runId, key, workItem: product.workItems[0]!, product };
  }

  it("J03 a leased build pause awaits the owning stop and durable held state", async () => {
    const f = await fixture();
    await h.adminDb().execute(sql`UPDATE project.workflow_work_items SET state = 'running', attempt = 1,
      lease_owner = 'same-store-owner', lease_expires_at = '2999-01-01T00:00:00.000Z' WHERE id = ${f.workItem.id}`);
    let release: () => void = () => undefined;
    const closing = new Promise<void>((resolve) => { release = resolve; });
    let started: () => void = () => undefined;
    const stopped = new Promise<void>((resolve) => { started = resolve; });
    let acknowledged = false;
    const pending = applyCccPlanningBuildControl({ store: h.store(), runId: f.runId, request: "pause", actor: "ryan",
      stopLinkedBuild: async (store, stop) => {
        expect(store).toBe(h.store()); expect(stop).toEqual({ workItemId: f.workItem.id, request: "pause" });
        started(); await closing;
        await h.store().transitionWorkflowWorkItem(f.workItem.id, "held", { expectedState: "running", expectedAttempt: 1,
          expectedLeaseOwner: "same-store-owner", attempt: 1, leaseOwner: null, leaseExpiresAt: null, blockedReason: PAUSED });
        return true;
      } }).then((value) => { acknowledged = true; return value; });
    await stopped;
    expect(acknowledged).toBe(false);
    expect(await inspectCccPlanningRun(h.layer(), f.runId)).toMatchObject({ state: "building", pendingControl: { request: "pause" } });
    release();
    expect(await pending).toMatchObject({ appliedDirectly: true, controlSeq: 1 });
    expect(await inspectCccPlanningRun(h.layer(), f.runId)).toMatchObject({ state: "paused", pendingControl: null });
    const proofPath = join(h.rootDir(), ".ccc-prd-test-proof/verify.mjs");
    const bytes = await readFile(proofPath);
    const before = await inspectCccPlanningRun(h.layer(), f.runId);
    try {
      await writeFile(proofPath, Buffer.concat([bytes, Buffer.from("// changed fixture\n")]));
      await expect(fixture()).rejects.toThrow("J03 immutable repository fixture drift");
      expect(await inspectCccPlanningRun(h.layer(), f.runId)).toEqual(before);
    } finally {
      await writeFile(proofPath, bytes);
    }
  });
  it("J03 unleased controls preserve the native item attempt and effect identity across duplicate pause and resume", async () => {
    const f = await fixture();
    const before = await h.store().getWorkflowWorkItem(f.workItem.id);
    const pause = () => applyCccPlanningBuildControl({ store: h.store(), runId: f.runId, request: "pause", actor: "ryan" });
    expect(await pause()).toMatchObject({ appliedDirectly: true, controlSeq: 1 });
    expect(await pause()).toMatchObject({ appliedDirectly: true, controlSeq: 1, noop: true });
    await h.adminDb().execute(sql`UPDATE project.workflow_work_items SET state = 'running', lease_owner = 'unconfirmed-owner',
      lease_expires_at = '2999-01-01T00:00:00.000Z' WHERE id = ${f.workItem.id}`);
    expect(await pause()).toMatchObject({ appliedDirectly: false, controlSeq: 1, noop: true });
    await h.adminDb().execute(sql`UPDATE project.workflow_work_items SET state = 'held', lease_owner = NULL,
      lease_expires_at = NULL WHERE id = ${f.workItem.id}`);
    expect(await h.store().getWorkflowWorkItem(f.workItem.id)).toMatchObject({ state: "held", attempt: before!.attempt,
      runId: before!.runId, stableWorkflowRunId: before!.stableWorkflowRunId });
    expect(await applyCccPlanningBuildControl({ store: h.store(), runId: f.runId, request: "resume", actor: "ryan" }))
      .toMatchObject({ appliedDirectly: true, controlSeq: 2 });
    expect(await h.store().getWorkflowWorkItem(f.workItem.id)).toMatchObject({ state: "runnable", attempt: before!.attempt,
      runId: before!.runId, stableWorkflowRunId: before!.stableWorkflowRunId });
    const cancel = () => applyCccPlanningBuildControl({ store: h.store(), runId: f.runId, request: "cancel", actor: "ryan" });
    expect(await cancel()).toMatchObject({ appliedDirectly: true, controlSeq: 3 });
    expect(await cancel()).toMatchObject({ appliedDirectly: true, controlSeq: 3, noop: true });
    await expect(applyCccPlanningBuildControl({ store: h.store(), runId: f.runId, request: "resume", actor: "ryan" }))
      .rejects.toMatchObject({ code: "CCC_PLANNING_RUN_TERMINAL" });
  });

  it("J03 a missing same-store owner leaves a durable pending pause rather than claiming children stopped", async () => {
    const f = await fixture();
    await h.adminDb().execute(sql`UPDATE project.workflow_work_items SET state = 'running', attempt = 1,
      lease_owner = 'another-store-owner', lease_expires_at = '2999-01-01T00:00:00.000Z' WHERE id = ${f.workItem.id}`);
    expect(await applyCccPlanningBuildControl({ store: h.store(), runId: f.runId, request: "pause", actor: "ryan" }))
      .toMatchObject({ appliedDirectly: false, controlSeq: 1 });
    expect(await inspectCccPlanningRun(h.layer(), f.runId)).toMatchObject({ state: "building", pendingControl: { request: "pause" } });
    expect(await h.store().getWorkflowWorkItem(f.workItem.id)).toMatchObject({ state: "running", leaseOwner: "another-store-owner" });
  });

  it("J03 an owner acknowledgment without durable closure is refused and the pending request survives", async () => {
    const f = await fixture();
    await h.adminDb().execute(sql`UPDATE project.workflow_work_items SET state = 'running', attempt = 1,
      lease_owner = 'same-store-owner', lease_expires_at = '2999-01-01T00:00:00.000Z' WHERE id = ${f.workItem.id}`);
    await expect(applyCccPlanningBuildControl({ store: h.store(), runId: f.runId, request: "pause", actor: "ryan",
      stopLinkedBuild: async () => true })).rejects.toMatchObject({ code: "CCC_PLANNING_WRITER_CLOSURE_UNCONFIRMED" });
    expect(await inspectCccPlanningRun(h.layer(), f.runId)).toMatchObject({ pendingControl: { request: "pause" } });
  });

  it("J03 a restarted applier applies the recorded pause without another audit request and resumes importing", async () => {
    const f = await fixture("importing");
    await recordCccPlanningBuildControl(h.layer(), { runId: f.runId, request: "pause", actor: "ryan" });
    expect(await applyPendingCccPlanningBuildControl({ store: h.store(), runId: f.runId }))
      .toMatchObject({ appliedDirectly: true, controlSeq: 1 });
    expect(await applyCccPlanningBuildControl({ store: h.store(), runId: f.runId, request: "resume", actor: "ryan" }))
      .toMatchObject({ appliedDirectly: true, controlSeq: 2 });
    expect(await inspectCccPlanningRun(h.layer(), f.runId)).toMatchObject({ state: "importing", pendingControl: null });
  });

  it("J03 pauses and resumes an approval-parked run while preserving its authority requirement", async () => {
    const f = await fixture("awaiting_execution_authority");
    const hold = "ccc-permanent:CCC_CAMPAIGN_LIVE_EXECUTION_APPROVAL_REQUIRED";
    await h.adminDb().execute(sql`UPDATE project.workflow_work_items SET state = 'manual-required',
      blocked_reason = ${hold}, last_error = ${`${hold}: ccc-planning:${f.runId}:r1:a${f.workItem.attempt}`}
      WHERE id = ${f.workItem.id}`);
    expect(await applyCccPlanningBuildControl({ store: h.store(), runId: f.runId, request: "pause", actor: "ryan" }))
      .toMatchObject({ appliedDirectly: true, controlSeq: 1 });
    expect(await inspectCccPlanningRun(h.layer(), f.runId)).toMatchObject({ state: "paused", pendingControl: null });
    expect(await applyCccPlanningBuildControl({ store: h.store(), runId: f.runId, request: "resume", actor: "ryan" }))
      .toMatchObject({ appliedDirectly: true, controlSeq: 2 });
    expect(await inspectCccPlanningRun(h.layer(), f.runId)).toMatchObject({ state: "awaiting_execution_authority",
      stateCode: "CCC_PLANNING_AWAITING_EXECUTION_AUTHORITY", pendingControl: null });
    expect(await h.store().getWorkflowWorkItem(f.workItem.id)).toMatchObject({ state: "runnable", attempt: f.workItem.attempt });
    expect((await h.adminDb().execute(sql`SELECT 1 FROM project.ccc_campaign_execution_authorizations WHERE project_id = ${f.product.projectId}`)).length).toBe(0);
  });

  it("J03 terminal success honors a pending pause and resume checks acceptance without requeueing completed work", async () => {
    const f = await fixture();
    const before = await h.store().getWorkflowWorkItem(f.workItem.id);
    await recordCccPlanningBuildControl(h.layer(), { runId: f.runId, request: "pause", actor: "ryan" });
    await h.store().transitionWorkflowWorkItem(f.workItem.id, "succeeded", { expectedState: "runnable",
      expectedAttempt: f.workItem.attempt, expectedLeaseOwner: null, leaseOwner: null, leaseExpiresAt: null });
    expect(await inspectCccPlanningRun(h.layer(), f.runId)).toMatchObject({ state: "paused", pendingControl: null });
    expect(await applyPendingCccPlanningBuildControl({ store: h.store(), runId: f.runId }))
      .toMatchObject({ appliedDirectly: true, controlSeq: 1, noop: true });
    expect(await applyCccPlanningBuildControl({ store: h.store(), runId: f.runId, request: "pause", actor: "ryan" }))
      .toMatchObject({ appliedDirectly: true, controlSeq: 1, noop: true });
    expect(await applyCccPlanningBuildControl({ store: h.store(), runId: f.runId, request: "resume", actor: "ryan" }))
      .toMatchObject({ appliedDirectly: true, controlSeq: 2 });
    expect(await inspectCccPlanningRun(h.layer(), f.runId)).toMatchObject({ state: "failed", pendingControl: null,
      stateCode: "CCC_PLANNING_FINAL_JUDGMENT_MISSING" });
    expect(await h.store().getWorkflowWorkItem(f.workItem.id)).toMatchObject({ state: "succeeded", attempt: before!.attempt,
      runId: before!.runId, stableWorkflowRunId: before!.stableWorkflowRunId, leaseOwner: null, leaseExpiresAt: null });
    expect(await applyPendingCccPlanningBuildControl({ store: h.store(), runId: f.runId }))
      .toMatchObject({ appliedDirectly: true, controlSeq: 2, noop: true });
  });

  it("J03 restarted control drain recovers a succeeded item with an unapplied pause", async () => {
    const f = await fixture();
    await recordCccPlanningBuildControl(h.layer(), { runId: f.runId, request: "pause", actor: "ryan" });
    // Simulate the already-committed native terminal row left by the pre-repair mapping/savepoint.
    await h.adminDb().execute(sql`UPDATE project.workflow_work_items SET state = 'succeeded' WHERE id = ${f.workItem.id}`);
    expect(await applyPendingCccPlanningBuildControls({ store: h.store() })).toEqual([
      expect.objectContaining({ runId: f.runId, appliedDirectly: true, controlSeq: 1 }),
    ]);
    expect(await inspectCccPlanningRun(h.layer(), f.runId)).toMatchObject({ state: "paused", pendingControl: null });
    expect(await applyPendingCccPlanningBuildControls({ store: h.store() })).toEqual([]);
    expect(await h.store().getWorkflowWorkItem(f.workItem.id)).toMatchObject({ state: "succeeded", attempt: f.workItem.attempt });
  });

  it("J03 a newer cancel wins a pending pause racing native success without acknowledging the stale sequence", async () => {
    const f = await fixture();
    await h.adminDb().execute(sql`UPDATE project.workflow_work_items SET state = 'running', attempt = 1,
      lease_owner = 'same-store-owner', lease_expires_at = '2999-01-01T00:00:00.000Z' WHERE id = ${f.workItem.id}`);
    expect(await applyCccPlanningBuildControl({ store: h.store(), runId: f.runId, request: "pause", actor: "ryan",
      stopLinkedBuild: async () => {
        await recordCccPlanningBuildControl(h.layer(), { runId: f.runId, request: "cancel", actor: "ryan" });
        await h.store().transitionWorkflowWorkItem(f.workItem.id, "succeeded", { expectedState: "running", expectedAttempt: 1,
          expectedLeaseOwner: "same-store-owner", leaseOwner: null, leaseExpiresAt: null });
        return true;
      } })).toMatchObject({ appliedDirectly: false, controlSeq: 1 });
    expect(await inspectCccPlanningRun(h.layer(), f.runId)).toMatchObject({ state: "cancelled", controlSeq: 2, pendingControl: null });
    expect(await applyPendingCccPlanningBuildControl({ store: h.store(), runId: f.runId }))
      .toMatchObject({ appliedDirectly: true, controlSeq: 2, noop: true });
    expect(await h.store().getWorkflowWorkItem(f.workItem.id)).toMatchObject({ state: "succeeded", attempt: 1,
      leaseOwner: null, leaseExpiresAt: null });
  });

  it("J03 a pause call preserves its recorded sequence when cancel arrives before the applier first reads the run", async () => {
    for (const settleCancelFirst of [false, true]) {
    const f = await fixture("building", settleCancelFirst ? "settled-cancel" : "pending-cancel");
    const layer = h.layer();
    let reachedRead: () => void = () => undefined;
    const beforeRead = new Promise<void>((resolve) => { reachedRead = resolve; });
    let releaseRead: () => void = () => undefined;
    const continueRead = new Promise<void>((resolve) => { releaseRead = resolve; });
    const delayedLayer = new Proxy(layer, { get(target, property, receiver) {
      if (property !== "transactionImmediate") return Reflect.get(target, property, receiver);
      return async (...args: Parameters<typeof layer.transactionImmediate>) => {
        reachedRead(); await continueRead;
        return layer.transactionImmediate(...args);
      };
    } });
    const getter = vi.spyOn(h.store(), "getAsyncLayer").mockReturnValue(layer)
      .mockReturnValueOnce(layer).mockReturnValueOnce(delayedLayer);
    try {
      const pending = applyCccPlanningBuildControl({ store: h.store(), runId: f.runId, request: "pause", actor: "ryan" });
      await beforeRead;
      expect(await inspectCccPlanningRun(layer, f.runId)).toMatchObject({ controlSeq: 1, pendingControl: { request: "pause" } });
      await recordCccPlanningBuildControl(layer, { runId: f.runId, request: "cancel", actor: "ryan" });
      if (settleCancelFirst) expect(await applyPendingCccPlanningBuildControl({ store: h.store(), runId: f.runId }))
        .toMatchObject({ controlSeq: 2, appliedDirectly: true });
      releaseRead();
      const result = await pending;
      expect(result).toMatchObject({ controlSeq: 1, appliedDirectly: false });
      expect(result.noop).not.toBe(true);
      expect(await inspectCccPlanningRun(layer, f.runId)).toMatchObject({ state: "cancelled", controlSeq: 2, pendingControl: null });
      expect(await h.store().getWorkflowWorkItem(f.workItem.id)).toMatchObject({ state: "cancelled", attempt: f.workItem.attempt });
    } finally {
      releaseRead(); getter.mockRestore();
    }
    }
  });

  it("J03 pending control drain continues independent runs after one owner fails", async () => {
    const blocked = await fixture("building", "blocked");
    const ready = await fixture("building", "ready");
    await h.adminDb().execute(sql`UPDATE project.workflow_work_items SET state = 'running', attempt = 1,
      lease_owner = 'same-store-owner', lease_expires_at = '2999-01-01T00:00:00.000Z' WHERE id = ${blocked.workItem.id}`);
    for (const f of [blocked, ready]) await recordCccPlanningBuildControl(h.layer(), { runId: f.runId, request: "pause", actor: "ryan" });
    const results = await applyPendingCccPlanningBuildControls({ store: h.store(), stopLinkedBuild: async () => {
      throw new CccPlanningRefusal("CCC_PLANNING_WRITER_CLOSURE_UNCONFIRMED", "private child process error");
    } });
    expect(results).toEqual(expect.arrayContaining([
      expect.objectContaining({ runId: blocked.runId, appliedDirectly: false, code: "CCC_PLANNING_WRITER_CLOSURE_UNCONFIRMED" }),
      expect.objectContaining({ runId: ready.runId, appliedDirectly: true }),
    ]));
    expect(JSON.stringify(results)).not.toContain("private child process error");
    expect(await inspectCccPlanningRun(h.layer(), blocked.runId)).toMatchObject({ state: "building", pendingControl: { request: "pause" } });
    expect(await inspectCccPlanningRun(h.layer(), ready.runId)).toMatchObject({ state: "paused", pendingControl: null });
  });

});
