import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import {
  canonicalCccPrdJson, cccPlanningBindingHash, cccPlanningRole, cccPlanningTurnKey, computeCccPlanningClosureDigest,
  drizzleSql as sql, getCccPlanningRunForTask, importCccPrdBundle, inspectCccPlanningRun,
  inspectCccPrdProductStatus, registerCccRunningRuntimeDistManifest,
  type CccPlanningArtifactKind, type CccPlanningArtifactRef, type CccPlanningRouteBinding,
  type CccPlanningVerifierBundleV1, type CccReviewVerdict,
} from "@fusion/core";
import { createAdmittedCccPrdImportTestProductFixture, createCccPrdImportTestProductExecutionPolicy } from "../../../core/src/__test-utils__/ccc-prd-import-fixture.js";
import { createSharedPgTaskStoreTestHarness, pgDescribe } from "../../../core/src/__test-utils__/pg-test-harness.js";
import { cccPlanningRuns } from "../../../core/src/postgres/schema/ccc-planning.js";
import { cccCampaignProofAttempts } from "../../../core/src/postgres/schema/ccc-campaign-proof-attempt.js";
import { createCccPlanningReviewPort } from "../ccc-planning/review-port.js";
import { cccPlanningProofCertificateId, readNativeCccPlanningProofCertificate } from "../ccc-planning/proof-certificate.js";
import { createCccPlanningArtifactPort, createCccPlanningLedgerPort, type CccPlanningSessionFactory } from "../ccc-planning/ports.js";
import { assembleCccPlanningSpecReady } from "../ccc-planning/spec-ready.js";
import { readCccPlanningStageArtifact } from "../ccc-planning/stages/shared.js";
import { nativeCccPlanningPromptPacket } from "../ccc-planning/native-prompts.js";
import { renderCccPlanningPrompt } from "../ccc-planning/prompts.js";
import { createCccCampaignProofSuiteHandler } from "../ccc-campaign-proof-execution.js";
import { CCC_PLANNING_SESSION_WATCHDOG_MS, CccPlanningSessionWatchdogError } from "../ccc-planning/controller.js";
import { WorkflowGraphExecutor, type WorkflowNodeHandler } from "../workflow-graph-executor.js";

const sha = (v: string) => createHash("sha256").update(v).digest("hex");
const FAR = "2999-01-01T00:00:00.000Z";
const RUNTIME = sha("rv-runtime");
const COMMIT = "c".repeat(40); const TREE = "d".repeat(40);
const POLICY = { promptVersion: "fixture", promptDigest: sha("prompt"), toolPolicyVersion: "fixture", toolPolicyDigest: sha("tools") };
type Open = Parameters<CccPlanningSessionFactory["open"]>[0];

pgDescribe("campaign review port and proof certificate (RV, PostgreSQL)", () => {
  const h = createSharedPgTaskStoreTestHarness({ prefix: "fusion_rv" });
  beforeAll(async () => { await h.beforeAll(); registerCccRunningRuntimeDistManifest(RUNTIME); });
  beforeEach(h.beforeEach); afterAll(h.afterAll);

  async function fixture(runtime = RUNTIME, answerCount = 0) {
    let revision = 1;
    const runId = `ccc-plan:${sha(h.rootDir()).slice(0, 24)}`; const taskId = "RV-PLAN"; const key = `${runId}:r${answerCount + 1}`;
    const { bundle, semanticProofToolchainPaths } = await createAdmittedCccPrdImportTestProductFixture(h.rootDir(), key);
    const imported = await importCccPrdBundle({ bundle, semanticProofToolchainPaths, idempotencyKey: key,
      executionPolicy: createCccPrdImportTestProductExecutionPolicy(bundle), store: h.store(), layer: h.layer(), rootDir: h.rootDir() });
    const product = (await inspectCccPrdProductStatus({ layer: h.layer(), rootDir: h.rootDir(), idempotencyKey: key }))!;
    const projectId = product.projectId; const now = new Date().toISOString(); const item = product.workItems[0]!;
    const entities = await h.layer().db.execute(sql`SELECT entity_id, native_id FROM project.ccc_prd_import_entities
      WHERE project_id = ${projectId} AND import_id = ${imported.importId} AND entity_type = 'task' ORDER BY ordinal`) as unknown as Array<{ entity_id: string; native_id: string }>;
    const entity = entities[0]!; const finalEntity = entities.at(-1)!;
    const campaign = (await h.store().getCccCampaignContextForTask(entity.native_id))!;
    await h.layer().db.execute(sql`INSERT INTO project.tasks (project_id,id,description,"column",created_at,updated_at)
      VALUES (${projectId}, ${taskId}, 'RV fixture', 'todo', ${now}, ${now})`);
    await h.layer().db.insert(cccPlanningRuns).values({ projectId, runId, planningTaskId: taskId, mode: "build", budgetProfile: "standard", roleProfile: "full-v2",
      policyVersion: "ccc-planning.budget-policy.v1", policyDigest: sha("policy"), requestDigest: sha("request"), requestBytes: 7,
      targetRepository: h.rootDir(), admittedBase: bundle.targetRepository.baseCommit, grantDigest: sha("grant"),
      authorityReceiptSha256: sha("receipt"), authorityReceiptJson: "{}", runtimeDistManifestSha256: runtime, state: "admitted", deadlineAt: FAR,
      planningAllocation: 1536, implementationAllocation: 3072, reviewProofAllocation: 512,
      researchFetchAllocation: 24, researchBytesAllocation: 1048576, createdAt: now, updatedAt: now });
    await h.layer().db.execute(sql`UPDATE project.workflow_work_items SET state = 'running', attempt = 1,
      lease_owner = 'rv-owner', lease_expires_at = ${FAR} WHERE project_id = ${projectId} AND id = ${item.id}`);
    await h.layer().db.execute(sql`INSERT INTO project.workflow_work_items
      (project_id,id,run_id,task_id,node_id,kind,state,attempt,lease_owner,lease_expires_at,created_at,updated_at)
      VALUES (${projectId}, 'RV-PLAN-WORK', ${runId}, ${taskId}, 'review', 'task', 'running', 1, 'rv-plan-owner', ${FAR}, ${now}, ${now})`);
    const fence = { kind: "campaign", workItemId: item.id, runId: `ccc-prd:${imported.importId}`, attempt: 1,
      leaseOwner: "rv-owner", originTaskId: item.taskId } as const;
    const artifacts = createCccPlanningArtifactPort(h.layer()); const ledger = createCccPlanningLedgerPort(h.layer());
    async function publish(kind: CccPlanningArtifactKind, stageId: Open["stageId"], value: unknown, inputs: readonly CccPlanningArtifactRef[] = [], producer?: Parameters<typeof artifacts.publishCccPlanningArtifact>[0]["producer"]) {
      const record = await artifacts.publishCccPlanningArtifact({ planningTaskId: taskId, runId,
        slot: { runRevision: revision, stageId, slot: kind.replaceAll("_", "").slice(0, 20), version: 1 }, kind,
        contentSchema: `ccc-planning.${kind.replaceAll("_", "-")}.v1`, content: { type: "json", value }, inputs,
        producer: producer ?? { kind: "controller", roleId: "controller", instanceId: `rv:${kind}` }, policy: POLICY, status: "complete",
        fence: stageId === "admission" ? { kind: "admission" } : stageId === "g7" || stageId === "g8"
          ? { kind: "campaign_work_item_lease", workItemId: item.id, runId: fence.runId as `ccc-prd:${string}`, attempt: 1, leaseOwner: "rv-owner" }
          : { kind: "work_item_lease", workItemId: "RV-PLAN-WORK", runId, attempt: 1, leaseOwner: "rv-plan-owner" } });
      return { artifactKey: record.key, digest: record.envelope.outputDigest };
    }
    const originalRequest = await publish("original_request", "admission", "Print answer");
    const answers: CccPlanningArtifactRef[] = []; const questions: CccPlanningArtifactRef[] = [];
    for (let index = 0; index < answerCount; index++) {
      if (index === 0) await h.layer().db.execute(sql`UPDATE project.ccc_planning_runs SET state = 'running' WHERE run_id = ${runId}`);
      const role = cccPlanningRole("intent-assessor");
      questions.push(await publish("decision_request", "intent", { schema: "ccc-planning.decision-request.v1", question: `Which output ${index + 1}?`, options: ["JSON", "text"], context: [] }, [originalRequest, ...answers],
        { kind: "model", roleId: "intent-assessor", instanceId: `rv-question:${revision}`, requestedModel: role.modelId, resolvedModel: role.modelId, routeReceiptDigest: sha("question-route") }));
      await ledger.transitionCccPlanningRunState({ runId, from: "running", to: "awaiting_intent", stateCode: "CCC_PLANNING_AWAITING_INTENT",
        fence: { kind: "planning", workItemId: "RV-PLAN-WORK", runId, attempt: 1, leaseOwner: "rv-plan-owner", originTaskId: taskId } });
      const status = await ledger.inspectCccPlanningRun(runId);
      const answer = await ledger.answerCccPlanningDecision({ runId, decisionId: status.awaitingDecision!.decisionId, answer: index === 0 ? "Print JSON." : "Use two-space indentation.", actor: "operator" });
      revision = answer.revision;
      const record = (await artifacts.listCccPlanningArtifacts(taskId)).find((record) => record.key === answer.answerArtifactKey)!;
      answers.push({ artifactKey: record.key, digest: record.envelope.outputDigest });
    }
    const verifier: CccPlanningVerifierBundleV1 = { schema: "ccc-planning.verifier-bundle.v1", files: [
      { path: "Taskfile.yml", mode: "100644", content: "version: '3'" }, { path: "proof/answer.mjs", mode: "100644", content: "assert(true)" }],
      proofs: [{ id: "answer", requirementIds: ["REQ-answer"], files: ["proof/answer.mjs"], taskfileTask: "verify:answer" }],
      controls: [{ id: "wrong", requirementId: "REQ-answer", files: [{ path: "src/answer.mjs", content: "wrong" }] }] };
    const oracleSuiteHash = sha(canonicalCccPrdJson(verifier));
    const reviewed = { originalRequest,
      acceptanceCases: await publish("acceptance_cases", "intent", { cases: [] }, [originalRequest, ...answers]),
      requirementMap: await publish("requirement_map", "spec", { requirements: [] }, [originalRequest]),
      finalPrd: await publish("final_prd", "spec", { text: "PRD" }, [originalRequest]),
      technicalAnnex: await publish("technical_annex", "spec", { text: "annex" }, [originalRequest]),
      taskPlan: await publish("task_plan", "plan", { schema: "ccc-planning.task-plan.v1", tasks: [{ id: entity.entity_id,
        title: "Print answer", description: "Print the requested answer", requirementIds: ["REQ-answer"], dependencyTaskIds: [], proofIds: ["answer"],
        ownedPaths: ["src/answer.mjs"], allowedWriteRoots: ["src/answer.mjs"], protectedActionIds: [] }], edges: [], protectedActions: [] }, [originalRequest]),
      routingPlan: await publish("routing_plan", "plan", { routes: [] }, [originalRequest]),
      verifierBundle: await publish("verifier_bundle", "verifier", verifier, [originalRequest]),
      oracleAudit: await publish("verifier_audit", "verifier", { oracleSuiteHash }, [originalRequest]),
    };
    const finalAdjudication = await publish("adjudication", "review", { schema: "ccc-planning.adjudication.v1", epoch: 1,
      candidate: Object.values(reviewed), reviews: [reviewed.oracleAudit], objections: [], blockingFindings: 0, verdict: "approve",
      approved: { finalPrd: reviewed.finalPrd, technicalAnnex: reviewed.technicalAnnex, taskPlan: reviewed.taskPlan } }, Object.values(reviewed));
    const roots = Object.values({ ...reviewed, finalAdjudication });
    const closure = await artifacts.resolveCccPlanningInputClosure(taskId, roots); const base = bundle.targetRepository.baseCommit;
    const ready = assembleCccPlanningSpecReady({ runId, runRevision: revision, mode: "build", target: { projectId, repositoryPath: h.rootDir(), admittedBase: base },
      reviewed: { ...reviewed, finalAdjudication }, closure, gates: (["G0", "G1", "G2", "G3", "G4", "G5"] as const).map((gate) => ({ gate,
        verdict: "pass", evidence: roots, inputClosureDigest: computeCccPlanningClosureDigest(closure) })),
      verifierBaseline: { parent: base, files: verifier.files.map((f) => ({ path: f.path, mode: f.mode, blobOid: "b".repeat(40), sha256: sha(f.content) })),
        treeOid: TREE, author: { name: "RV", email: "rv@example.invalid", date: "2026-10-16T00:00:00Z" },
        committer: { name: "RV", email: "rv@example.invalid", date: "2026-10-16T00:00:00Z" }, message: "RV verifier", predictedCommitOid: base },
      preparationCompile: { targetKind: "disposable_clone", packetHash: sha("packet"), sidecarHash: sha("sidecar"), bundleHash: sha("bundle"), toolchainDigest: sha("tools"), diagnostics: [] },
      graphAdmission: { graphDigest: sha("graph"), diagnostics: [] }, spend: { planningCallsIssued: 1, planningAllocation: 1536, implementationReserved: 0, reviewProofReserved: 0 } });
    await publish("spec_ready", "specready", ready, roots);
    for (const state of [...answerCount ? [] : ["running"], "spec_ready", "importing"]) await h.layer().db.execute(sql`UPDATE project.ccc_planning_runs SET state = ${state} WHERE run_id = ${runId}`);
    await h.layer().db.execute(sql`UPDATE project.ccc_planning_runs SET import_id = ${imported.importId}, import_idempotency_key = ${key},
      import_intent_digest = ${sha("intent")}, implementation_transferred = 64 WHERE run_id = ${runId}`);
    await h.layer().db.execute(sql`UPDATE project.ccc_planning_runs SET state = 'building' WHERE run_id = ${runId}`);
    const run = (await getCccPlanningRunForTask(h.layer(), taskId))!;
    const opens: Open[] = []; let accepted = true; let disposed = 0;
    let runBarrier: ((signal: AbortSignal) => Promise<void>) | null = null;
    let disposeBarrier: (() => Promise<void>) | null = null;
    const sessions: CccPlanningSessionFactory = { open: async (open) => {
      opens.push(open); const role = cccPlanningRole(open.roleId);
      const fields: Omit<CccPlanningRouteBinding, "bindingHash"> = { kind: "ccc-planning-route.v1", projectId, runId, runRevision: revision, taskId,
        stageId: open.stageId, roleId: open.roleId, roleClass: role.roleClass, lineageId: open.lineageId, nodeAttemptOrdinal: open.nodeAttemptOrdinal,
        phase: "review_proof", providerId: "fixture-minimax", modelId: role.modelId, transport: "pi", receiptAdapterId: "terminal-route-sse-comments.v1",
        toolsetDigest: sha("tools"), promptDigest: sha("prompt"), policyDigest: sha("policy"), grantDigest: run.grantDigest };
      const binding = { ...fields, bindingHash: cccPlanningBindingHash(fields) };
      return { binding, dispose: async () => { await disposeBarrier?.(); disposed++; }, run: async () => {
        await runBarrier?.(open.signal);
        const turnKey = cccPlanningTurnKey({ projectId, runId, revision, stageId: open.stageId, roleId: open.roleId, lineageId: open.lineageId, nodeAttemptOrdinal: 1 });
        const permit = await ledger.admitCccPlanningDispatch({ binding, turnKey, dispatchKey: "pi-stream:1", fence: open.fence, preflight: false });
        if (permit.kind !== "dispatch-permit") throw new Error("fixture review dispatch refused");
        const omniRoute = { final: { provider: role.family, model: role.modelId.split("/")[1]! } };
        await ledger.settleCccPlanningCall({ ...permit.scope, outcome: "committed", evidenceDigest: sha(permit.scope.attemptKey), observerId: "rv-fixture",
          effectiveRoute: { effectiveProvider: binding.providerId, effectiveModel: binding.modelId, usage: { inputTokens: 2, outputTokens: 2 }, cost: { kind: "unknown", reason: "subscription" }, receiptSource: "stream-usage", omniRoute } });
        const verdict: CccReviewVerdict = { verdict: accepted ? "accept" : "reject", findings: [] };
        const ref = await publish(open.stageId === "g7" ? "task_review" : "final_judgment", open.stageId, verdict, open.inputs,
          { kind: "model", roleId: open.roleId, instanceId: turnKey, attemptRef: permit.scope.attemptKey,
            requestedModel: role.modelId, resolvedModel: role.modelId, routeReceiptDigest: sha(canonicalCccPrdJson(omniRoute)) });
        return { submitted: [ref], verdict };
      } };
    } };
    async function proof(phase: "task" | "final_integrated", proofId = "answer") {
      const proofTask = phase === "task" ? entity : finalEntity;
      const evidence = { schema: "ccc-prd.proof-evidence.v2", proofId, phase, sourceCommit: COMMIT, sourceTree: TREE, passed: true,
        clauseResults: [{ clauseId: "AC-answer", passed: true }], positiveCaseResults: [{ caseId: "positive", passed: true }], negativeControlResults: [] };
      const stdoutTail = canonicalCccPrdJson(evidence);
      const terminalEnvelope = { schema: "ccc-prd.proof-terminal-envelope.v2", kind: "verified", proofId, phase, sourceCommit: COMMIT, sourceTree: TREE,
        passed: true, exitCode: 0, durationMs: 7, stdoutSha256: sha(stdoutTail), stderrSha256: sha(""), changedPathsSha256: sha("[]"),
        stdoutTail, stderrTail: "", timedOut: false, killed: false, warnings: [], evidence, evidenceSha256: sha(canonicalCccPrdJson(evidence)) };
      await h.layer().db.insert(cccCampaignProofAttempts).values({ projectId, attemptKey: `ccc-proof-attempt-${sha(phase + proofId)}`, controllerToken: `ccc-proof-controller-${randomUUID()}`,
        importId: imported.importId, campaignId: campaign.campaignId, taskId: proofTask.native_id, semanticTaskId: proofTask.entity_id, proofId,
        packetHash: campaign.packetHash, sidecarHash: campaign.sidecarHash, bundleHash: campaign.bundleHash,
        manifestHash: campaign.manifestHash, campaignBindingHash: sha("fixture-binding"), targetRepository: h.rootDir(), targetBase: base,
        sourceCommit: COMMIT, sourceTree: TREE, definitionSha256: sha("definition"), command: "task verify:answer", commandSha256: sha("task verify:answer"),
        workItemId: item.id, runId: fence.runId, workItemAttempt: 1, state: "committed", attemptContractVersion: "v2", phase,
        verifierClosureSha256: sha("closure"), candidateInputsSha256: sha("inputs"), executionToolchainSha256: sha("toolchain"),
        resultSuccess: 1, exitCode: 0, durationMs: 7, stdoutSha256: terminalEnvelope.stdoutSha256, stderrSha256: terminalEnvelope.stderrSha256,
        changedPathsSha256: terminalEnvelope.changedPathsSha256, stdoutTail, stderrTail: "", timedOut: 0, killed: 0, warnings: [],
        terminalEnvelope, terminalEnvelopeSha256: sha(canonicalCccPrdJson(terminalEnvelope)), proofEvidence: evidence,
        proofEvidenceSha256: terminalEnvelope.evidenceSha256, createdAt: now, updatedAt: now, dispatchedAt: now, settledAt: now });
      return terminalEnvelope;
    }
    const prompts: string[] = [];
    const wrap = createCccPlanningReviewPort({ layer: h.layer(), ledger, artifacts, sessions, promptFor: async (open) => {
      if (!answerCount) return "Review the sealed candidate";
      const values = await Promise.all(open.inputs.map((ref) => readCccPlanningStageArtifact({ run: open.run, artifacts }, ref)));
      const prompt = renderCccPlanningPrompt(open.roleId, nativeCccPlanningPromptPacket(open, values, {} as Parameters<typeof nativeCccPlanningPromptPacket>[2])).prompt;
      prompts.push(prompt); return prompt;
    } });
    const raw: WorkflowNodeHandler = async () => ({ outcome: "success", contextPatch: { "ccc:proof:source-commit": COMMIT,
      "ccc:proof:source-tree": TREE, "ccc:proof:ids": ["answer"], "ccc:proof:results": [{ resultSuccess: false }] } });
    const invoke = (phase: "task" | "final_integrated", signal = new AbortController().signal) => wrap(raw)({ id: `rv-${phase}`, kind: "gate", config: { cccProofPhase: phase } } as Parameters<WorkflowNodeHandler>[0], {
      task: {} as Parameters<WorkflowNodeHandler>[1]["task"], settings: undefined, context: {}, signal,
      execution: { originTaskId: item.taskId, nativeTaskId: (phase === "task" ? entity : finalEntity).native_id,
        semanticTaskId: (phase === "task" ? entity : finalEntity).entity_id, semanticTask: {} as Parameters<WorkflowNodeHandler>[1]["task"],
        runId: fence.runId, visitIdentity: { nodeId: "rv", materializedNodeId: "rv" }, executionFence: fence } });
    return { run, imported, product, item, artifacts, opens, invoke, proof, oracleSuiteHash, projectId, taskId, answers, questions, prompts, originalRequest,
      reject: () => { accepted = false; }, disposed: () => disposed,
      runReviewGraph: async () => {
        const task = await h.store().getTask(item.taskId); const semanticTask = await h.store().getTask(entity.native_id);
        return new WorkflowGraphExecutor({ runId: fence.runId, executionFence: Object.freeze({ workItemId: fence.workItemId,
          runId: fence.runId, leaseOwner: fence.leaseOwner, attempt: fence.attempt }),
          resolveNodeExecution: () => ({ semanticTask, semanticTaskId: entity.entity_id, nativeTaskId: entity.native_id }),
          handlers: { gate: wrap(raw), script: async () => { throw new Error("rejected review ran its successor"); } } }).run(task,
          { experimentalFeatures: { workflowGraphExecutor: true } }, { version: "v1", name: "rv-rejection", nodes: [
            { id: "start", kind: "start" }, { id: "review", kind: "gate", config: { cccProofPhase: "task" } },
            { id: "successor", kind: "script" }, { id: "end", kind: "end" },
          ], edges: [{ from: "start", to: "review" }, { from: "review", to: "successor", condition: "success" },
            { from: "successor", to: "end", condition: "success" }] });
      },
      blockReview: (onRun: (signal: AbortSignal) => Promise<void>, onDispose: () => Promise<void>) => { runBarrier = onRun; disposeBarrier = onDispose; } };
  }

  it("uses candidate snapshots and settled PostgreSQL results while charging only review_proof", async () => {
    const f = await fixture(); const envelope = await f.proof("task");
    const before = await inspectCccPlanningRun(h.layer(), f.run.runId);
    expect((await f.invoke("task")).outcome).toBe("success");
    expect(f.opens[0]).toMatchObject({ stageId: "g7", roleId: "task-reviewer", phase: "review_proof", readSnapshot: { kind: "candidate", commit: COMMIT, tree: TREE }, fence: { kind: "campaign" } });
    expect(f.disposed()).toBe(1);
    const after = await inspectCccPlanningRun(h.layer(), f.run.runId);
    expect(after.budgets.reviewProof.spent).toBe(before.budgets.reviewProof.spent + 1);
    expect(after.budgets.implementation.spent).toBe(before.budgets.implementation.spent);
    const record = (await f.artifacts.listCccPlanningArtifacts(f.taskId)).find((r) => r.envelope.kind === "proof_results")!;
    const result = JSON.parse((await f.artifacts.readCccPlanningArtifact(f.taskId, record.key))!.text);
    expect(result.results).toEqual([expect.objectContaining({ proofId: "answer", exitCode: 0, resultSuccess: true,
      durationMs: 7, terminalEnvelopeSha256: sha(canonicalCccPrdJson(envelope)) })]);
    expect(record.envelope.fence.kind).toBe("campaign_work_item_lease");
  });

  it("refuses missing settled proof evidence before publishing or reserving a review", async () => {
    const f = await fixture();
    await expect(f.invoke("task")).rejects.toMatchObject({ code: "CCC_PLANNING_REVIEWED_BYTES_DRIFT" });
    expect(f.opens).toHaveLength(0);
    expect((await inspectCccPlanningRun(h.layer(), f.run.runId)).budgets.reviewProof.spent).toBe(0);
    expect((await f.artifacts.listCccPlanningArtifacts(f.taskId)).some((r) => r.envelope.kind === "proof_results")).toBe(false);
  });

  it("refuses runtime drift before any review reservation", async () => {
    const f = await fixture(sha("other-runtime")); await f.proof("task");
    await expect(f.invoke("task")).rejects.toMatchObject({ code: "CCC_PLANNING_RUNTIME_NOT_PERMITTED" });
    expect(f.opens).toHaveLength(0);
    expect((await inspectCccPlanningRun(h.layer(), f.run.runId)).budgets.reviewProof.spent).toBe(0);
  });

  it("parks rejection with the exact permanent code and never runs a successor or claims coding repair", async () => {
    const f = await fixture(); await f.proof("task"); f.reject();
    const graph = await f.runReviewGraph();
    expect(graph.outcome).toBe("failure"); expect(graph.visitedNodeIds).not.toContain("successor");
    expect(graph.context["ccc:retry-classification"]).toBe("ccc-permanent:CCC_PLANNING_REVIEW_REJECTED");
    await h.store().transitionWorkflowWorkItem(f.item.id, "manual-required", { expectedState: "running", expectedAttempt: 1,
      expectedLeaseOwner: "rv-owner", attempt: 1, leaseOwner: null, leaseExpiresAt: null, blockedReason: graph.context["ccc:retry-classification"] as string });
    expect(await h.store().getWorkflowWorkItem(f.item.id)).toMatchObject({ blockedReason: "ccc-permanent:CCC_PLANNING_REVIEW_REJECTED" });
    expect(await inspectCccPlanningRun(h.layer(), f.run.runId)).toMatchObject({ state: "verification_failed", stateCode: "CCC_PLANNING_CODING_REPAIR_NOT_RUN", counters: { repairChunksUsed: 0 } });
  });

  it.each([{ answerCount: 1, revision: 2 }, { answerCount: 2, revision: 3 }])("seals explicit operator answers for G7 and G8 at revision $revision and preserves native certificate acceptance", async ({ answerCount, revision }) => {
    const f = await fixture(RUNTIME, answerCount);
    await f.proof("task"); await f.invoke("task"); await f.proof("final_integrated");
    const result = await f.invoke("final_integrated");
    expect(f.run.revision).toBe(revision);
    for (const open of f.opens) {
      expect(open.inputs).toContainEqual(f.originalRequest);
      for (const answer of f.answers) expect(open.inputs).toContainEqual(answer);
      for (const question of f.questions) expect(open.inputs).not.toContainEqual(question);
      expect(new Set(open.inputs.map((ref) => ref.artifactKey)).size).toBe(open.inputs.length);
    }
    expect(f.prompts.at(-1)).toContain("Print JSON.");
    if (revision === 3) expect(f.prompts.at(-1)).toContain("Use two-space indentation.");
    const record = (await f.artifacts.listCccPlanningArtifacts(f.taskId)).find((r) => r.envelope.kind === "proof_certificate")!;
    const certificate = JSON.parse((await f.artifacts.readCccPlanningArtifact(f.taskId, record.key))!.text);
    expect(result.contextPatch?.["ccc:planning:proof-certificate-id"]).toBe(certificate.proofCertificateId);
    expect((await f.invoke("final_integrated")).contextPatch).toEqual(result.contextPatch);
    expect(f.opens).toHaveLength(2);
    await h.store().transitionWorkflowWorkItem(f.item.id, "succeeded", { expectedState: "running", expectedAttempt: 1, expectedLeaseOwner: "rv-owner", attempt: 1, leaseOwner: null, leaseExpiresAt: null });
    const status = await inspectCccPlanningRun(h.layer(), f.run.runId);
    expect(status.state).toBe("accepted");
    expect(await readNativeCccPlanningProofCertificate({ layer: h.layer(), status })).toEqual({ proofCertificateId: certificate.proofCertificateId, oracleSuiteHash: f.oracleSuiteHash });
  });

  it("publishes one deterministic immutable G8 certificate and validates the accepted native closure", async () => {
    const f = await fixture(); const taskEnvelope = await f.proof("task"); await f.invoke("task"); await f.proof("final_integrated");
    const result = await f.invoke("final_integrated");
    expect((await f.invoke("final_integrated")).contextPatch).toEqual(result.contextPatch);
    expect(f.opens).toHaveLength(2);
    expect(f.opens[1]).toMatchObject({ stageId: "g8", readSnapshot: { kind: "candidate", commit: COMMIT, tree: TREE } });
    const record = (await f.artifacts.listCccPlanningArtifacts(f.taskId)).find((r) => r.envelope.kind === "proof_certificate")!;
    const certificate = JSON.parse((await f.artifacts.readCccPlanningArtifact(f.taskId, record.key))!.text);
    expect(certificate.proofCertificateId).toBe(cccPlanningProofCertificateId(certificate));
    expect(result.contextPatch?.["ccc:planning:proof-certificate-id"]).toBe(certificate.proofCertificateId);
    expect(record.envelope).toMatchObject({ producer: { kind: "controller" }, stageId: "g8", fence: { kind: "campaign_work_item_lease" } });
    const before = await inspectCccPlanningRun(h.layer(), f.run.runId);
    expect(await readNativeCccPlanningProofCertificate({ layer: h.layer(), status: before })).toBeNull();
    await h.store().transitionWorkflowWorkItem(f.item.id, "succeeded", { expectedState: "running", expectedAttempt: 1, expectedLeaseOwner: "rv-owner", attempt: 1, leaseOwner: null, leaseExpiresAt: null });
    const status = await inspectCccPlanningRun(h.layer(), f.run.runId);
    expect(status.state).toBe("accepted");
    expect(await readNativeCccPlanningProofCertificate({ layer: h.layer(), status })).toEqual({ proofCertificateId: certificate.proofCertificateId, oracleSuiteHash: f.oracleSuiteHash });
    await expect(h.layer().db.execute(sql`UPDATE project.task_documents SET content = '{}' WHERE project_id = ${f.projectId} AND task_id = ${f.taskId} AND key = ${record.key}`)).rejects.toThrow();
    expect(await readNativeCccPlanningProofCertificate({ layer: h.layer(), status: { ...status, revision: 2 } })).toBeNull();
    await h.layer().db.execute(sql`UPDATE project.ccc_campaign_proof_attempts SET terminal_envelope_sha256 = ${sha("changed-task-envelope")}
      WHERE project_id = ${f.projectId} AND import_id = ${f.imported.importId} AND phase = 'task'`);
    expect(await readNativeCccPlanningProofCertificate({ layer: h.layer(), status })).toBeNull();
    await h.layer().db.execute(sql`UPDATE project.ccc_campaign_proof_attempts SET terminal_envelope_sha256 = ${sha(canonicalCccPrdJson(taskEnvelope))}
      WHERE project_id = ${f.projectId} AND import_id = ${f.imported.importId} AND phase = 'task'`);
    await h.layer().db.execute(sql`UPDATE project.ccc_campaign_proof_attempts SET terminal_envelope_sha256 = ${sha("changed-envelope")}
      WHERE project_id = ${f.projectId} AND import_id = ${f.imported.importId} AND phase = 'final_integrated'`);
    expect(await readNativeCccPlanningProofCertificate({ layer: h.layer(), status })).toBeNull();
  });

  it("refuses an accepted anchor with no certificate and a pending control before review dispatch", async () => {
    const f = await fixture(); await f.proof("task");
    await h.layer().db.execute(sql`UPDATE project.ccc_planning_runs SET control_request = 'pause', control_revision = 1,
      control_requested_at = ${new Date().toISOString()} WHERE run_id = ${f.run.runId}`);
    await expect(f.invoke("task")).rejects.toMatchObject({ code: "CCC_PLANNING_REVIEWED_BYTES_DRIFT" });
    expect(f.opens).toHaveLength(0);
    await h.layer().db.execute(sql`UPDATE project.ccc_planning_runs SET control_request = NULL, control_revision = NULL,
      control_requested_at = NULL, state = 'accepted' WHERE run_id = ${f.run.runId}`);
    const status = await inspectCccPlanningRun(h.layer(), f.run.runId);
    expect(await readNativeCccPlanningProofCertificate({ layer: h.layer(), status })).toBeNull();
  });

  it("refuses G8 without accepted task reviews and emits no certificate", async () => {
    const f = await fixture(); await f.proof("final_integrated");
    await expect(f.invoke("final_integrated")).rejects.toMatchObject({ code: "CCC_PLANNING_REVIEWED_BYTES_DRIFT" });
    expect(f.opens).toHaveLength(0);
    expect((await f.artifacts.listCccPlanningArtifacts(f.taskId)).some((r) => r.envelope.kind === "proof_certificate")).toBe(false);
  });

  it("bounds the final review with the shared watchdog and awaits session closure before returning", async () => {
    const f = await fixture(); await f.proof("task"); await f.invoke("task"); await f.proof("final_integrated");
    let started: () => void = () => undefined; const running = new Promise<void>((resolve) => { started = resolve; });
    let release: () => void = () => undefined; const disposal = new Promise<void>((resolve) => { release = resolve; });
    let disposalStarted = false; let settled = false; const stop = new AbortController();
    f.blockReview(async (signal) => { started(); await new Promise<void>((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    }); }, async () => { disposalStarted = true; await disposal; });
    const schedule = globalThis.setTimeout;
    let expire: (() => void) | undefined;
    const timer = vi.spyOn(globalThis, "setTimeout").mockImplementation((handler, delay, ...args) => {
      if (delay === CCC_PLANNING_SESSION_WATCHDOG_MS) {
        expire = () => handler(...args);
        return schedule(() => undefined, delay);
      }
      return schedule(handler, delay, ...args);
    });
    const pending = f.invoke("final_integrated", stop.signal).then((result) => { settled = true; return result; }, (error: unknown) => { settled = true; return error; });
    try {
      await running;
      expect(expire).toBeTypeOf("function"); expire!();
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(disposalStarted).toBe(true); expect(settled).toBe(false);
      expect((await f.artifacts.listCccPlanningArtifacts(f.taskId)).some((r) => r.envelope.kind === "proof_certificate")).toBe(false);
      release(); expect(await pending).toBeInstanceOf(CccPlanningSessionWatchdogError);
      expect(f.disposed()).toBe(2);
    } finally { stop.abort(new Error("fixture cleanup")); release(); await pending; timer.mockRestore(); }
  });

  it("leaves unlinked handlers unchanged and wires the native proof handler composition seam", async () => {
    const marker = { outcome: "success", value: "unlinked" } as const;
    const never = () => { throw new Error("unlinked planning service was called"); };
    const wrapper = createCccPlanningReviewPort({ layer: { db: { execute: never } } as never, ledger: {} as never,
      artifacts: {} as never, sessions: {} as never, promptFor: never });
    const context = { context: {}, settings: undefined, task: {} } as Parameters<WorkflowNodeHandler>[1];
    const node = { id: "unlinked", kind: "gate" } as Parameters<WorkflowNodeHandler>[0];
    expect(await wrapper(async () => marker)(node, context)).toBe(marker);
    const native = createCccCampaignProofSuiteHandler({ rootDir: h.rootDir(), store: h.store(), reviewPort: () => async () => marker });
    expect(await native(node, context)).toBe(marker);
  });
});
