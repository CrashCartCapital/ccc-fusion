import { execFile as exec } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, realpath, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { canonicalCccPrdJson, cccPlanningBaselineBranchRef, cccPlanningRole, computeCccPlanningClosureDigest, drizzleSql as sql, getCccPlanningRunForTask,
  importCccPrdBundle, listCccPlanningArtifacts, type CccPlanningArtifactKind, type CccPlanningArtifactRef, type CccPlanningRoleId,
  type CccPlanningRequirementMapV1, type CccPlanningTaskPlanV1, type CccPlanningVerifierBundleV1 } from "@fusion/core";
import { createSharedPgTaskStoreTestHarness, pgDescribe } from "../../../core/src/__test-utils__/pg-test-harness.js";
import { cccPlanningRuns } from "../../../core/src/postgres/schema/ccc-planning.js";
import { runCccPlanningImportBridge, type CccPlanningImportBridgeDependencies } from "../ccc-planning/import-bridge.js";
import { compileCccPlanningReviewedPacket, resolveNativeCccPlanningCompileTools } from "../ccc-planning/native-compilation.js";
import { createCccPlanningArtifactPort, createCccPlanningLedgerPort, type CccPlanningStageContext } from "../ccc-planning/ports.js";
import { assembleCccPlanningSpecReady } from "../ccc-planning/spec-ready.js";
import { prepareCccPlanningVerifier } from "../ccc-planning/verifier-prep.js";
import { applyCccPlanningVerifierBaselineRecipe } from "../ccc-planning/verifier-baseline-recipe.js";
import * as gitBoundary from "../ccc-planning/verifier-baseline-recipe.js";
import { publishCccPlanningControllerArtifact } from "../ccc-planning/stages/shared.js";
const execFile = promisify(exec);
const sha = (v: string) => createHash("sha256").update(v).digest("hex");
const request = "Print the hello message.";
const map: CccPlanningRequirementMapV1 = { schema: "ccc-planning.requirement-map.v1", requirements: [{ id: "REQ-1", title: "Hello", statement: "Print hello", proofIds: ["hello"], clauses: [{ id: "001", text: request, derivation: { kind: "request", requestQuotes: [request], acceptanceCaseIds: ["AC-1"] } }] }], nonGoals: [] };
const plan: CccPlanningTaskPlanV1 = { schema: "ccc-planning.task-plan.v1", tasks: [{ id: "T1", title: "Hello", description: "Print hello from src/hello.mjs.", requirementIds: ["REQ-1"], dependencyTaskIds: [], proofIds: ["hello"], ownedPaths: ["src/hello.mjs"], allowedWriteRoots: ["src/hello.mjs"], protectedActionIds: [] }], edges: [], protectedActions: [] };
const verifier: CccPlanningVerifierBundleV1 = { schema: "ccc-planning.verifier-bundle.v1", files: [
  { path: "Taskfile.yml", mode: "100644", content: 'version: "3"\ntasks:\n  verify:hello:\n    cmds:\n      - node proof/hello.mjs src/hello.mjs\n' },
  { path: "proof/hello.mjs", mode: "100644", content: 'import test from "node:test"; import assert from "node:assert/strict"; test("hello", async () => { const m = await import("../src/hello.mjs"); assert.equal(m.hello, "Hello", "[REQ-1]"); });\n' },
], proofs: [{ id: "hello", requirementIds: ["REQ-1"], files: ["Taskfile.yml", "proof/hello.mjs"], taskfileTask: "verify:hello" }], controls: [{ id: "wrong", requirementId: "REQ-1", files: [{ path: "src/hello.mjs", content: 'export const hello = "Wrong";' }] }] };
pgDescribe("planning import bridge (IB2, PostgreSQL)", () => {
  const h = createSharedPgTaskStoreTestHarness({ prefix: "fusion_ib2" });
  beforeAll(h.beforeAll); beforeEach(h.beforeEach); afterAll(h.afterAll);
  afterEach(() => vi.restoreAllMocks());
  const disposers: Array<() => Promise<void>> = [];
  afterAll(async () => { for (const dispose of disposers) await dispose(); });
  let tools: Awaited<ReturnType<typeof resolveNativeCccPlanningCompileTools>>;
  beforeAll(async () => { tools = await resolveNativeCccPlanningCompileTools(resolve("../cli/dist")); });
  async function git(root: string, ...args: string[]) { return (await execFile("git", ["-c", "core.fsmonitor=false", ...args], { cwd: root })).stdout.trim(); }
  async function fixture(options: { deadlineMs?: number; combo?: boolean; wrongAuthority?: boolean } = {}) {
    const root = await realpath(await mkdtemp(join(h.rootDir(), "ib2-target-"))); await git(root, "init", "--initial-branch=main"); await mkdir(join(root, "src"));
    await writeFile(join(root, "src/hello.mjs"), 'export const hello = "Wrong";\n'); await writeFile(join(root, ".gitignore"), ".fusion/\n");
    await git(root, "add", "src/hello.mjs", ".gitignore"); await git(root, "-c", "user.name=IB2 fixture", "-c", "user.email=ib2@example.invalid", "commit", "-m", "B0");
    const b0 = await git(root, "rev-parse", "HEAD"); const runId = `ccc-plan:${sha(root).slice(0, 24)}`; const projectId = h.layer().projectId || "__legacy_unscoped__";
    const taskId = "IB2-PLAN"; const now = new Date().toISOString(); const deadlineAt = new Date(Date.now() + (options.deadlineMs ?? 172_800_000)).toISOString();
    const receipt = { mode: "build", project: { projectId }, deadlineAt, phaseCallCaps: { planning: 1536, implementation: 3072, reviewProof: 1536 }, target: { repositoryRealpath: root, baseCommit: b0, admittedFusionPaths: ["Taskfile.yml", "proof/**"] }, expiresAt: deadlineAt,
      permittedProtectedActions: [{ kind: "live_execution", release: "operator" }] };
    await h.layer().db.execute(sql`INSERT INTO project.tasks(project_id,id,description,"column",created_at,updated_at) VALUES(${projectId},${taskId},${request},'todo',${now},${now})`);
    await h.layer().db.insert(cccPlanningRuns).values({ projectId, runId, planningTaskId: taskId, mode: "build", budgetProfile: "standard", roleProfile: "full-v2", policyVersion: "ccc-planning.budget-policy.v1", policyDigest: sha("policy"), requestDigest: sha(request), requestBytes: Buffer.byteLength(request), targetRepository: root, admittedBase: b0, grantDigest: sha("grant"), authorityReceiptSha256: sha(canonicalCccPrdJson(receipt)), authorityReceiptJson: canonicalCccPrdJson(receipt), runtimeDistManifestSha256: sha("runtime"), state: "admitted", deadlineAt, planningAllocation: 1536, implementationAllocation: 3072, reviewProofAllocation: 1536, researchFetchAllocation: 24, researchBytesAllocation: 16_777_216, createdAt: now, updatedAt: now });
    const fence = { kind: "planning", workItemId: "IB2-WORK", runId, attempt: 1, leaseOwner: "ib2-host", originTaskId: taskId } as const;
    await h.layer().db.execute(sql`INSERT INTO project.workflow_work_items(project_id,id,run_id,task_id,node_id,kind,state,attempt,lease_owner,lease_expires_at,created_at,updated_at) VALUES(${projectId},${fence.workItemId},${runId},${taskId},'import','task','running',1,${fence.leaseOwner},${deadlineAt},${now},${now})`);
    const artifacts = createCccPlanningArtifactPort(h.layer()); const ledger = createCccPlanningLedgerPort(h.layer());
    const publish = async (kind: CccPlanningArtifactKind, value: unknown, stageId: "admission" | "spec" | "specready", role?: CccPlanningRoleId, inputs: readonly CccPlanningArtifactRef[] = []) => {
      const effectiveStage = kind === "acceptance_cases" ? "intent" : ["task_plan", "routing_plan"].includes(kind) ? "plan" : ["verifier_bundle", "verifier_audit"].includes(kind) ? "verifier" : kind === "adjudication" ? "review" : stageId;
      const record = await artifacts.publishCccPlanningArtifact({ planningTaskId: taskId, runId, slot: { runRevision: 1, stageId: effectiveStage, slot: kind.replaceAll("_", "").slice(0, 22), version: 1 }, kind, contentSchema: `ccc-planning.${kind.replaceAll("_", "-")}.v1`, content: typeof value === "string" ? { type: "text", bytes: Buffer.from(value) } : { type: "json", value }, inputs,
        producer: role ? { kind: "model", roleId: role, instanceId: `fixture:${role}`, requestedModel: cccPlanningRole(role).modelId, resolvedModel: cccPlanningRole(role).modelId, routeReceiptDigest: sha("route") } : { kind: "controller", roleId: "controller", instanceId: "fixture" }, policy: { promptVersion: "fixture", promptDigest: sha("prompt"), toolPolicyVersion: "fixture", toolPolicyDigest: sha("tool") }, status: "complete", fence: stageId === "admission" ? { kind: "admission" } : { kind: "work_item_lease", workItemId: fence.workItemId, runId, attempt: 1, leaseOwner: fence.leaseOwner } }); return { artifactKey: record.key, digest: record.envelope.outputDigest }; };
    const requestRef = await publish("original_request", request, "admission"); const grant = await publish("admission_grant", { fixture: true }, "admission"); const authority = await publish("authority_receipt", options.wrongAuthority ? { ...receipt, mode: "spec" } : receipt, "admission");
    const reviewed = { originalRequest: requestRef, acceptanceCases: await publish("acceptance_cases", { schema: "ccc-planning.acceptance-cases.v1", cases: [{ id: "AC-1", statement: request, requestQuotes: [request] }], exclusions: [] }, "spec", "intent-assessor", [requestRef]), requirementMap: await publish("requirement_map", map, "spec", "spec-author", [requestRef]), finalPrd: await publish("final_prd", "# Model PRD\nPrint hello.", "spec", "spec-author", [requestRef]), technicalAnnex: await publish("technical_annex", "# Model annex\nOne module.", "spec", "spec-author", [requestRef]), taskPlan: await publish("task_plan", plan, "spec", "execution-planner", [requestRef]), routingPlan: await publish("routing_plan", { schema: "ccc-planning.routing-plan.v1", routes: [{ taskId: "T1", providerId: "writer", modelId: options.combo ? "combo/routine" : "glm/glm-5.3-flash", transport: "pi" }] }, "spec", "execution-planner", [requestRef]), verifierBundle: await publish("verifier_bundle", verifier, "spec", "verifier-author", [requestRef]), oracleAudit: await publish("verifier_audit", { kind: "pass" }, "spec", undefined, [requestRef]) };
    const finalAdjudication = await publish("adjudication", { schema: "ccc-planning.adjudication.v1", epoch: 1, candidate: Object.values(reviewed), reviews: [reviewed.oracleAudit], objections: [], blockingFindings: 0, verdict: "approve", approved: { finalPrd: reviewed.finalPrd, technicalAnnex: reviewed.technicalAnnex, taskPlan: reviewed.taskPlan } }, "spec", undefined, Object.values(reviewed));
    const named = { ...reviewed, finalAdjudication }; const closure = [grant, ...Object.values(named)];
    const prepared = await prepareCccPlanningVerifier({ targetRoot: root, b0, verifierBundle: verifier }); disposers.push(prepared.dispose);
    const spec = assembleCccPlanningSpecReady({ runId, runRevision: 1, mode: "build", target: { projectId, repositoryPath: root, admittedBase: b0 }, reviewed: named, closure, gates: (["G0", "G1", "G2", "G3", "G4", "G5"] as const).map((gate) => ({ gate, verdict: "pass", evidence: closure, inputClosureDigest: computeCccPlanningClosureDigest(closure) })), verifierBaseline: prepared.verifierBaseline, preparationCompile: { targetKind: "disposable_clone", packetHash: sha("prep-packet"), sidecarHash: sha("prep-sidecar"), bundleHash: sha("prep-bundle"), toolchainDigest: tools.toolchainDigest, diagnostics: [] }, graphAdmission: { graphDigest: sha(canonicalCccPrdJson(plan)), diagnostics: [] }, spend: { planningCallsIssued: 1, planningAllocation: 1536, implementationReserved: 0, reviewProofReserved: 0 } });
    const specReady = await publish("spec_ready", spec, "specready", undefined, closure);
    for (const state of ["running", "spec_ready", "importing"]) await h.layer().db.execute(sql`UPDATE project.ccc_planning_runs SET state=${state} WHERE project_id=${projectId} AND run_id=${runId}`);
    const run = (await getCccPlanningRunForTask(h.layer(), taskId))!; const ctx = { run, stageId: "import", fence, artifacts, ledger, signal: new AbortController().signal } as CccPlanningStageContext;
    const facts = { targetRepository: { path: root, baseCommit: b0 }, admittedWriteRoots: [{ path: join(root, ".fusion"), purpose: "Artifacts" }, { path: join(root, "src"), purpose: "Implementation" }], bounds: { maxRequests: 3072, maxDurationMs: 172_800_000, maxConcurrency: 1 }, protectedActions: [] };
    const order: string[] = []; const importer = vi.fn(importCccPrdBundle);
    const deps = { compile: async (nextFacts: typeof facts) => compileCccPlanningReviewedPacket({ ctx, reviewed: named, facts: nextFacts, scratchRoot: await mkdtemp(join(prepared.b0Snapshot.scratchRoot, "compile-")), semanticProofCustodyRepositoryRoot: prepared.b0Snapshot.proofRoot, ...tools }),
      toolchainPaths: tools.toolchainPaths,
      ensureBaseline: async (input: Parameters<NonNullable<CccPlanningImportBridgeDependencies["ensureBaseline"]>>[0]) => { order.push("baseline-test-seam-no-checkout"); const branchRef = cccPlanningBaselineBranchRef(runId, 1);
        await publishCccPlanningControllerArtifact({ ...ctx, run: input.run, fence: input.fence }, { kind: "build_transition", slot: "baseline", contentSchema: "ccc-planning.build-transition.v1", content: { type: "json", value: { schema: "ccc-planning.build-transition.v1", b0, predictedCommitOid: spec.verifierBaseline.predictedCommitOid, branchRef, verifierBundle: named.verifierBundle, specReady } }, inputs: [specReady, named.verifierBundle] });
        await applyCccPlanningVerifierBaselineRecipe({ repositoryRoot: root, verifierBundle: verifier, recipe: prepared.verifierBaseline });
        return { b1: spec.verifierBaseline.predictedCommitOid, branchRef, replayed: false }; },
      preflight: { resolveSemanticProofToolchainPaths: () => tools.toolchainPaths, readTargetHead: async () => { order.push("head-test-seam-no-checkout"); return spec.verifierBaseline.predictedCommitOid; }, inspectVerifierConfinementReadiness: async () => ({ ready: true, backend: "sandbox-exec", code: "READY", message: "test seam" }), inspectSemanticProofSandboxReadiness: async () => ({ ready: true, backend: "sandbox-exec", code: "READY", message: "test seam", trustedPaths: [] }), assertSemanticProofVerifierConformance: async () => { order.push("conformance"); } },
      importCccPrdBundle: importer,
      release: async () => { await ledger.transitionCccPlanningRunState({ runId, from: "importing", to: "building", stateCode: null, fence }); return { kind: "released", authorizationId: "fixture", authorizationDigest: sha("release") }; },
    };
    const pins = [{ providerId: "planner", modelId: "glm/glm-5.3", family: "glm", settingsEntrySha256: sha("planner") }, { providerId: "writer", modelId: "glm/glm-5.3-flash", family: "glm", settingsEntrySha256: sha("writer") }, { providerId: "reviewer", modelId: "minimax/MiniMax-M3", family: "minimax", settingsEntrySha256: sha("reviewer") }];
    return { root, b0, ctx, spec, specReady, grant, authority, deps, order, importer, input: { layer: h.layer(), store: h.store(), ctx, specReady, facts, pins, receipt, receiptSha256: sha(canonicalCccPrdJson(receipt)) } };
  }
  it("G6 parks an insufficient native deadline before baseline, intent or importer effects", async () => {
    const f = await fixture({ deadlineMs: 3_600_000 });
    await expect(runCccPlanningImportBridge(f.input, f.deps)).resolves.toMatchObject({ kind: "budget_exhausted", code: "CCC_PLANNING_BUILD_FIT_INSUFFICIENT" });
    expect(f.importer).not.toHaveBeenCalled(); expect(f.order).toEqual([]);
    expect((await listCccPlanningArtifacts(h.layer(), f.ctx.run.planningTaskId)).some((r) => r.envelope.kind === "import_intent")).toBe(false);
    expect((await f.ctx.ledger.inspectCccPlanningRun(f.ctx.run.runId)).state).toBe("budget_exhausted");
  });
  it("runs baseline before shared conformance and publishes no intent after conformance refusal", async () => {
    const f = await fixture(); f.deps.preflight.assertSemanticProofVerifierConformance = async () => { throw Object.assign(new Error("conformance failed"), { code: "CCC_TEST_CONFORMANCE" }); };
    await expect(runCccPlanningImportBridge(f.input, f.deps)).resolves.toMatchObject({ kind: "refused", code: "CCC_TEST_CONFORMANCE" });
    expect(f.order.slice(0, 2)).toEqual(["baseline-test-seam-no-checkout", "head-test-seam-no-checkout"]); expect(f.importer).not.toHaveBeenCalled();
    expect((await listCccPlanningArtifacts(h.layer(), f.ctx.run.planningTaskId)).some((r) => r.envelope.kind === "import_intent")).toBe(false);
  });
  it("refuses observed target HEAD drift before intent and importer effects", async () => {
    const f = await fixture(); f.deps.preflight.readTargetHead = async () => f.b0;
    await expect(runCccPlanningImportBridge(f.input, f.deps)).resolves.toMatchObject({ kind: "refused", code: "CCC_PRD_TARGET_HEAD_DRIFT" }); expect(f.importer).not.toHaveBeenCalled();
  });
  it("rejects a combo writer before baseline and import effects", async () => {
    const f = await fixture({ combo: true });
    await expect(runCccPlanningImportBridge(f.input, f.deps)).resolves.toMatchObject({ kind: "refused", code: "CCC_PLANNING_ROUTE_NOT_ADMITTED" }); expect(f.order).toEqual([]); expect(f.importer).not.toHaveBeenCalled();
  });
  it("stores the deadline-headroom clamp once and reuses exact bounds after a crash before intent", async () => {
    const f = await fixture({ deadlineMs: 72_000_000 });
    await expect(runCccPlanningImportBridge(f.input, { ...f.deps, hooks: { afterPublish: async () => { throw new Error("after durable packet"); } } })).rejects.toThrow("after durable packet");
    const before = (await listCccPlanningArtifacts(h.layer(), f.ctx.run.planningTaskId)).find((r) => r.envelope.kind === "admission_facts")!;
    const stored = await f.ctx.artifacts.readCccPlanningArtifact(f.ctx.run.planningTaskId, before.key); const facts = JSON.parse(stored!.text);
    expect(facts.bounds.maxRequests).toBe(3072); expect(facts.bounds.maxDurationMs).toBe(Date.parse(f.ctx.run.deadlineAt) - Date.parse(facts.bounds.boundsComputedAt) - 30_000);
    expect(facts.bounds.clamps).toContainEqual({ field: "maxDurationMs", requested: 86_400_000, applied: facts.bounds.maxDurationMs, reason: "deadline-headroom" });
    await expect(runCccPlanningImportBridge(f.input, f.deps)).resolves.toMatchObject({ kind: "imported", replayed: false });
    const after = (await listCccPlanningArtifacts(h.layer(), f.ctx.run.planningTaskId)).filter((r) => r.envelope.kind === "admission_facts"); expect(after).toHaveLength(1); expect(after[0]!.envelope.outputDigest).toBe(before.envelope.outputDigest);
  });
  it("recovers a real lost_response_after_commit with one native import row through a labelled baseline seam", async () => {
    const f = await fixture(); const first = { ...f.deps, importCccPrdBundle: (i: Parameters<typeof importCccPrdBundle>[0]) => importCccPrdBundle({ ...i, failureInjection: { checkpoint: "lost_response_after_commit" } }) };
    await expect(runCccPlanningImportBridge(f.input, first)).rejects.toThrow();
    const rows = await h.layer().db.execute(sql`SELECT count(*)::int AS n FROM project.ccc_prd_imports WHERE project_id=${f.ctx.run.projectId}`) as unknown as Array<{ n: number }>;
    expect(rows[0]!.n).toBe(1);
    await expect(runCccPlanningImportBridge(f.input, f.deps)).resolves.toMatchObject({ kind: "imported", replayed: true }); expect(f.importer).not.toHaveBeenCalled();
    expect((await f.ctx.ledger.inspectCccPlanningRun(f.ctx.run.runId)).state).toBe("building");
    expect(await git(f.root, "rev-parse", "HEAD")).toBe(f.b0);
  });
  it("preserves the explicit native checkout gate without publishing an intent or calling the importer", async () => {
    const f = await fixture(); const native = gitBoundary.runCccPlanningGit;
    const calls = vi.spyOn(gitBoundary, "runCccPlanningGit").mockImplementation(async (root, args, data, identity) => {
      if (args[0] === "checkout") throw new Error("native checkout remains UNVERIFIED");
      return native(root, args, data, identity);
    });
    await expect(runCccPlanningImportBridge(f.input, { ...f.deps, ensureBaseline: undefined })).rejects.toThrow("native checkout remains UNVERIFIED");
    expect(calls.mock.calls.filter(([, args]) => args[0] === "checkout")).toHaveLength(1);
    expect(f.importer).not.toHaveBeenCalled(); expect(await git(f.root, "rev-parse", "HEAD")).toBe(f.b0);
    expect((await listCccPlanningArtifacts(h.layer(), f.ctx.run.planningTaskId)).some((r) => r.envelope.kind === "import_intent")).toBe(false);
  });
  it("resumes an interrupted packet publication using the same durable limits and exact compiler bytes", async () => {
    const f = await fixture(); const native = f.ctx.artifacts.publishCccPlanningArtifact;
    const ctx = { ...f.ctx, artifacts: { ...f.ctx.artifacts, publishCccPlanningArtifact: async (i: Parameters<typeof native>[0]) => {
      const result = await native(i); if (i.kind === "bundle") throw new Error("crash after bundle before execution plan"); return result;
    } } };
    await expect(runCccPlanningImportBridge({ ...f.input, ctx }, f.deps)).rejects.toThrow("crash after bundle before execution plan");
    await expect(runCccPlanningImportBridge(f.input, f.deps)).resolves.toMatchObject({ kind: "imported" });
    expect((await listCccPlanningArtifacts(h.layer(), f.ctx.run.planningTaskId)).filter((r) => r.envelope.kind === "bundle")).toHaveLength(1);
  });
  it("rejects a newer specification publication even when its slot version restarts at one", async () => {
    const f = await fixture();
    await f.ctx.artifacts.publishCccPlanningArtifact({ planningTaskId: f.ctx.run.planningTaskId, runId: f.ctx.run.runId,
      slot: { runRevision: 1, stageId: "repair", slot: "newannex", version: 1 }, kind: "technical_annex", contentSchema: "ccc-planning.technical-annex.v1",
      content: { type: "text", bytes: Buffer.from("# Changed annex\nOne new byte.") }, inputs: [f.spec.reviewed.originalRequest],
      producer: { kind: "model", roleId: "spec-author", instanceId: "repair-spec", requestedModel: "glm/glm-5.3", resolvedModel: "glm/glm-5.3", routeReceiptDigest: sha("route") },
      policy: { promptVersion: "fixture", promptDigest: sha("prompt"), toolPolicyVersion: "fixture", toolPolicyDigest: sha("tools") }, status: "complete",
      fence: { kind: "work_item_lease", workItemId: f.ctx.fence.workItemId, runId: f.ctx.run.runId, attempt: 1, leaseOwner: f.ctx.fence.leaseOwner } });
    await expect(runCccPlanningImportBridge(f.input, f.deps)).resolves.toMatchObject({ kind: "refused", code: "CCC_PLANNING_REVIEWED_BYTES_DRIFT" }); expect(f.importer).not.toHaveBeenCalled();
  });
  it("records the actual immutable Build authority separately from admission in the import intent", async () => {
    const f = await fixture(); await expect(runCccPlanningImportBridge(f.input, f.deps)).resolves.toMatchObject({ kind: "imported" });
    const record = (await listCccPlanningArtifacts(h.layer(), f.ctx.run.planningTaskId)).find((r) => r.envelope.kind === "import_intent")!;
    const intent = JSON.parse((await f.ctx.artifacts.readCccPlanningArtifact(f.ctx.run.planningTaskId, record.key))!.text);
    expect(intent.closure.admissionGrant).toEqual(f.grant); expect(intent.closure.buildGrant).toEqual(f.authority);
    expect(intent.closure.buildGrant).not.toEqual(intent.closure.admissionGrant);
  });
  it("refuses authority bytes that differ from the consumed Build grant before target effects", async () => {
    const f = await fixture({ wrongAuthority: true });
    await expect(runCccPlanningImportBridge(f.input, f.deps)).resolves.toMatchObject({ kind: "refused", code: "CCC_PLANNING_IMPORT_IDENTITY_DRIFT" });
    expect(f.importer).not.toHaveBeenCalled(); expect(f.order).toEqual([]); expect(await git(f.root, "status", "--porcelain")).toBe("");
  });
  it("refuses a changed caller write scope after durable bounds without creating an import", async () => {
    const f = await fixture();
    await expect(runCccPlanningImportBridge(f.input, { ...f.deps, hooks: { afterPublish: async () => { throw new Error("durable packet only"); } } })).rejects.toThrow("durable packet only");
    await expect(runCccPlanningImportBridge({ ...f.input, facts: { ...f.input.facts, admittedWriteRoots: [...f.input.facts.admittedWriteRoots, { path: join(f.root, "bin"), purpose: "Changed caller scope" }] } }, f.deps)).rejects.toMatchObject({ code: "CCC_PLANNING_ARTIFACT_SLOT_CONFLICT" });
    expect(f.importer).not.toHaveBeenCalled();
  });
  it("revalidates a resumed pre-link intent and restores importing under the new native lease", async () => {
    const f = await fixture();
    await expect(runCccPlanningImportBridge(f.input, { ...f.deps, hooks: { afterIntent: async () => { throw new Error("crash after intent"); } } })).rejects.toThrow("crash after intent");
    await f.ctx.ledger.transitionCccPlanningRunState({ runId: f.ctx.run.runId, from: "importing", to: "blocked_prerequisite", stateCode: "CCC_PLANNING_IMPORT_REPLAY_REFUSED", fence: f.ctx.fence });
    await h.layer().db.execute(sql`UPDATE project.workflow_work_items SET state='held',lease_owner=NULL,lease_expires_at=NULL WHERE project_id=${f.ctx.run.projectId} AND id=${f.ctx.fence.workItemId}`);
    await f.ctx.ledger.requestCccPlanningControl({ runId: f.ctx.run.runId, request: "resume", actor: "ib2-operator" });
    expect((await f.ctx.ledger.inspectCccPlanningRun(f.ctx.run.runId)).state).toBe("running");
    const fence = { ...f.ctx.fence, attempt: f.ctx.fence.attempt + 1 };
    await h.layer().db.execute(sql`UPDATE project.workflow_work_items SET state='running',lease_owner=${fence.leaseOwner},lease_expires_at=${f.ctx.run.deadlineAt} WHERE project_id=${f.ctx.run.projectId} AND id=${fence.workItemId} AND state='runnable' AND attempt=${fence.attempt}`);
    const ctx = { ...f.ctx, fence, run: (await getCccPlanningRunForTask(h.layer(), f.ctx.run.planningTaskId))! };
    const baseline = f.deps.ensureBaseline;
    await expect(runCccPlanningImportBridge({ ...f.input, ctx }, { ...f.deps, ensureBaseline: async (input) => {
      expect((await ctx.ledger.inspectCccPlanningRun(ctx.run.runId)).state).toBe("importing");
      return baseline(input);
    }, release: async () => { await ctx.ledger.transitionCccPlanningRunState({ runId: ctx.run.runId, from: "importing", to: "building", stateCode: null, fence }); return { kind: "released", authorizationId: "fixture", authorizationDigest: sha("release") }; } })).resolves.toMatchObject({ kind: "imported", replayed: true });
    expect(f.importer).toHaveBeenCalledTimes(1);
  });
});
