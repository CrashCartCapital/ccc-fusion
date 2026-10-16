import { createHash } from "node:crypto";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { cccPlanningBindingHash, cccPlanningRole, cccPlanningTurnKey, drizzleSql as sql, getCccPlanningRunForTask,
  type CccPlanningArtifactKind, type CccPlanningArtifactRef, type CccPlanningArtifactStatus, type CccPlanningRouteBinding,
  canonicalCccPrdJson, type CccReviewVerdict, type CccPlanningRequirementMapV1, type CccPlanningTaskPlanV1, type CccPlanningVerifierBundleV1 } from "@fusion/core";
import { createSharedPgTaskStoreTestHarness, pgDescribe } from "../../../core/src/__test-utils__/pg-test-harness.js";
import { cccPlanningRuns } from "../../../core/src/postgres/schema/ccc-planning.js";
import { createCccPlanningDescendantRegistry } from "../ccc-planning/controller.js";
import { createCccPlanningArtifactPort, createCccPlanningLedgerPort, type CccPlanningSessionFactory, type CccPlanningStageContext } from "../ccc-planning/ports.js";
import { runCccPlanningStageRole } from "../ccc-planning/stages/shared.js";
import type { CccPlanningBackStageDeps } from "../ccc-planning/stages/verifier.js";
import type { CccPlanningOracleGateResult } from "../ccc-planning/verifier-prep.js";
import { inspectCccPlanningCandidate } from "../ccc-planning/stages/review.js";
import { verifyCccPlanningSpecReadyClosure } from "../ccc-planning/spec-ready.js";
import { createCccPlanningBackStages } from "../ccc-planning/stages/specready.js";
import { renderCccPlanningFinalPrd, renderCccPlanningTechnicalAnnex } from "../ccc-planning/packet.js";
const PROJECT = "__legacy_unscoped__";
const NOW = "2026-10-16T12:00:00.000Z";
const FAR = "2999-01-01T00:00:00.000Z";
const sha = (v: string) => createHash("sha256").update(v).digest("hex");
type Open = Parameters<CccPlanningSessionFactory["open"]>[0];
type Submission = Readonly<{kind: CccPlanningArtifactKind; content: unknown; status?: CccPlanningArtifactStatus}>;
type Script = (open: Open) => Promise<readonly Submission[] | CccReviewVerdict>;
const cases = { schema: "ccc-planning.acceptance-cases.v1", cases: [{id: "AC-1", statement: "Print hello", requestQuotes: ["Print the hello message."]}], exclusions: [] };
const requirementMap: CccPlanningRequirementMapV1 = {schema: "ccc-planning.requirement-map.v1", requirements: [{id: "REQ-1", title: "Hello", statement: "Print hello", proofIds: ["hello"], clauses: [{id: "REQ-1-C1", text: "Print the hello message.", derivation: {kind: "request", requestQuotes: ["Print the hello message."], acceptanceCaseIds: ["AC-1"]}}]}], nonGoals: []};
const plan: CccPlanningTaskPlanV1 = {schema: "ccc-planning.task-plan.v1", tasks: [{id: "T1", title: "Hello", description: "Print hello from src/hello.mjs.", requirementIds: ["REQ-1"], dependencyTaskIds: [], proofIds: ["hello"], ownedPaths: ["src/hello.mjs"], allowedWriteRoots: ["src/hello.mjs"], protectedActionIds: []}], edges: [], protectedActions: []};
const routing = {schema: "ccc-planning.routing-plan.v1", routes: [{taskId: "T1", providerId: "ccc-glm", modelId: "glm/glm-5.3-flash", transport: "pi"}]};
const bundle: CccPlanningVerifierBundleV1 = {schema: "ccc-planning.verifier-bundle.v1", files: [{path: "Taskfile.yml", mode: "100644", content: 'version: "3"\ntasks:\n  verify:hello:\n    cmds:\n      - node test/hello.test.mjs src/hello.mjs\n'}, {path: "test/hello.test.mjs", mode: "100644", content: 'import assert from "node:assert/strict";\nassert.ok(false, "[REQ-1] hello");\n'}], proofs: [{id: "hello", requirementIds: ["REQ-1"], files: ["Taskfile.yml", "test/hello.test.mjs"], taskfileTask: "verify:hello"}], controls: [{id: "CTL-1", requirementId: "REQ-1", files: [{path: "src/hello.mjs", content: ""}]}]};
const facts = { targetRepository: {path: "/private/tmp/st2-target", baseCommit: "b".repeat(40)}, admittedWriteRoots: [{path: "/private/tmp/st2-target/.fusion", purpose: "Artifacts"}, {path: "/private/tmp/st2-target/src", purpose: "Implementation"}], bounds: {maxRequests: 3072, maxDurationMs: 3600000, maxConcurrency: 1}, protectedActions: []};
const baseline = {parent: "b".repeat(40), files: bundle.files.map(f => ({path: f.path, mode: f.mode, blobOid: "d".repeat(40), sha256: sha(f.content)})), treeOid: "a".repeat(40), author: {name: "Fixture", email: "fixture@example.invalid", date: "2026-10-16T00:00:00Z"}, committer: {name: "Fixture", email: "fixture@example.invalid", date: "2026-10-16T00:00:00Z"}, message: "Verifier", predictedCommitOid: "c".repeat(40)};
pgDescribe("back planning stages (ST2, PostgreSQL)", () => {
  const h = createSharedPgTaskStoreTestHarness({prefix: "fusion_st2"});
  beforeAll(h.beforeAll); beforeEach(h.beforeEach); afterAll(h.afterAll);
  let serial = 0;
  async function seed(mode: "spec" | "build" = "spec") {
    serial++;
    const taskId = `ST2-${serial}`;
    const runId = `ccc-plan:${sha(taskId).slice(0, 24)}`;
    const workItemId = `st2-item-${serial}`;
    await h.adminDb().execute(sql`INSERT INTO project.tasks (project_id,id,description,"column",lineage_id,created_at,updated_at)
      VALUES (${PROJECT},${taskId},'Print the hello message.','todo',${runId},${NOW},${NOW})`);
    await h.adminDb().insert(cccPlanningRuns).values({
      projectId: PROJECT, runId, planningTaskId: taskId, mode, budgetProfile: "standard", roleProfile: "full-v2",
      policyVersion: "ccc-planning.budget-policy.v1", policyDigest: sha("policy"), requestDigest: sha("Print the hello message."), requestBytes: 24,
      targetRepository: "/private/tmp/st2-target", admittedBase: "b".repeat(40), grantDigest: sha("grant"),
      authorityReceiptSha256: sha(runId), authorityReceiptJson: JSON.stringify({ runId }), runtimeDistManifestSha256: sha("runtime"),
      state: "admitted", deadlineAt: FAR, planningAllocation: 1536, implementationAllocation: 0, reviewProofAllocation: 0,
      researchFetchAllocation: 24, researchBytesAllocation: 25_165_824, createdAt: NOW, updatedAt: NOW,
    });
    await h.adminDb().execute(sql`INSERT INTO project.workflow_work_items
      (project_id,id,run_id,task_id,node_id,kind,state,attempt,lease_owner,lease_expires_at,created_at,updated_at)
      VALUES (${PROJECT},${workItemId},${runId},${taskId},'preflight','task','running',1,'st2-owner',${FAR},${NOW},${NOW})`);
    const run = (await getCccPlanningRunForTask(h.layer(), taskId))!;
    const artifacts = createCccPlanningArtifactPort(h.layer());
    const ledger = createCccPlanningLedgerPort(h.layer());
    const fence = { kind: "planning", workItemId, runId, attempt: 1, leaseOwner: "st2-owner", originTaskId: taskId } as const;
    const opens: Open[] = [];
    let disposed = 0;
    let script: Script = cleanScript;
    async function publish(kind: CccPlanningArtifactKind, content: unknown, stageId: Open["stageId"], roleId?: Open["roleId"], inputs: readonly CccPlanningArtifactRef[] = [], status: CccPlanningArtifactStatus = "complete") {
      const records = await artifacts.listCccPlanningArtifacts(taskId);
      const n = records.filter((r) => r.envelope.stageId === stageId && r.envelope.kind === kind && r.envelope.producer.roleId === (roleId ?? "controller")).length + 1;
      const record = await artifacts.publishCccPlanningArtifact({
        planningTaskId: taskId, runId, slot: { runRevision: run.revision, stageId, slot: `${roleId?.replaceAll("-", "").slice(0, 11) ?? "ctrl"}${kind.replaceAll("_", "").slice(0, 5)}${n}`, version: 1 },
        kind, contentSchema: `ccc-planning.${kind.replaceAll("_", "-")}.v1`,
        content: typeof content === "string" ? { type: "text", bytes: Buffer.from(content) } : { type: "json", value: content }, inputs,
        producer: roleId ? { kind: "model", roleId, instanceId: `fixture:${roleId}`, requestedModel: cccPlanningRole(roleId).modelId, resolvedModel: cccPlanningRole(roleId).modelId, routeReceiptDigest: sha("route") }
          : { kind: "controller", roleId: "controller", instanceId: "controller:st2" },
        policy: { promptVersion: "fixture", promptDigest: sha("prompt"), toolPolicyVersion: "fixture", toolPolicyDigest: sha("tools") },
        status, fence: stageId === "admission" ? { kind: "admission" } : { kind: "work_item_lease", workItemId, leaseOwner: fence.leaseOwner, attempt: 1, runId },
      });
      return { artifactKey: record.key, digest: record.envelope.outputDigest };
    }
    const sessions: CccPlanningSessionFactory = { open: async (open) => {
      opens.push(open);
      const role = cccPlanningRole(open.roleId);
      const base: Omit<CccPlanningRouteBinding, "bindingHash"> = {
        kind: "ccc-planning-route.v1", projectId: PROJECT, runId, runRevision: run.revision, taskId, stageId: open.stageId,
        roleId: open.roleId, roleClass: role.roleClass, lineageId: open.lineageId, nodeAttemptOrdinal: open.nodeAttemptOrdinal, phase: open.phase,
        providerId: `ccc-${role.family}`, modelId: role.modelId, transport: "pi", receiptAdapterId: "terminal-route-sse-comments.v1",
        toolsetDigest: sha("tools"), promptDigest: sha("prompt"), policyDigest: sha("policy"), grantDigest: sha("grant"),
      };
      const binding = { ...base, bindingHash: cccPlanningBindingHash(base) };
      return { binding, dispose: async () => { disposed++; }, run: async () => {
        const turnKey = cccPlanningTurnKey({ projectId: PROJECT, runId, revision: run.revision, stageId: open.stageId, roleId: open.roleId, lineageId: open.lineageId, nodeAttemptOrdinal: open.nodeAttemptOrdinal });
        const permit = await ledger.admitCccPlanningDispatch({ binding, turnKey, dispatchKey: "pi-stream:1", fence, preflight: open.preflight ?? false });
        if (permit.kind !== "dispatch-permit") throw new Error("fixture dispatch not permitted");
        const s = permit.scope;
        await ledger.settleCccPlanningCall({ ...s, outcome: "committed", evidenceDigest: sha(s.attemptKey), observerId: "st2-fixture",
          effectiveRoute: { effectiveProvider: binding.providerId, effectiveModel: binding.modelId, usage: { inputTokens: 2, outputTokens: 2 }, cost: { kind: "unknown", reason: "subscription" }, receiptSource: "stream-usage", omniRoute: { final: { provider: role.family, model: role.modelId.split("/")[1]! } } } });
        const result = await script(open);
        const submitted: CccPlanningArtifactRef[] = [];
        if (Array.isArray(result)) {
          for (const entry of result) submitted.push(await publish(entry.kind, entry.content, open.stageId, open.roleId, open.inputs, entry.status));
          return { submitted, verdict: null };
        }
        const verdict = result as CccReviewVerdict;
        const kind = open.roleId === "verifier-auditor" ? "oracle_review" : open.roleId === "product-adversary" ? "product_review" : "technical_review";
        submitted.push(await publish(kind, verdict, open.stageId, open.roleId, open.inputs));
        return { submitted, verdict };
      } };
    } };
    const context = (stageId: CccPlanningStageContext["stageId"]): CccPlanningStageContext => ({ run, stageId, fence, ledger, artifacts, sessions, signal: new AbortController().signal, descendants: createCccPlanningDescendantRegistry() });
    await publish("original_request", "Print the hello message.", "admission");
    let oracle: CccPlanningOracleGateResult = { kind: "pass", oracleSuiteHash: sha(canonicalCccPrdJson(bundle)), observations: [{phase: "b0", proofId: "hello", requirementId: null, exitCode: 1, stdoutSha256: sha("out"), stderrSha256: sha("err"), tests: 1}] };
    const deps: CccPlanningBackStageDeps = { promptFor: async (open) => JSON.stringify({role: open.roleId, inputs: open.inputs}),
      admissionFacts: async () => facts,
      resolveTarget: async () => ({ targetRoot: facts.targetRepository.path }),
      prepareVerifier: async () => ({ verifierBaseline: baseline, b0Snapshot: { proofRoot: "/private/tmp/st2-proof", scratchRoot: "/private/tmp/st2-scratch", b0: facts.targetRepository.baseCommit, deniedReadRoots: [] }, dispose: async () => {} }),
      runOracleGate: async () => oracle,
      preparationCompile: async () => ({ targetKind: "disposable_clone" as const, packetHash: sha("packet"), sidecarHash: sha("sidecar"), bundleHash: sha("bundle"), toolchainDigest: sha("toolchain"), diagnostics: [] as const }),
    };
    const stages = createCccPlanningBackStages(deps);
    for (const [kind, content, stage, role] of [
      ["admission_grant", {fixture: true}, "admission"], ["authority_receipt", {fixture: true}, "admission"],
      ["tool_fidelity_receipt", {passed: true}, "preflight"], ["acceptance_cases", cases, "intent", "intent-assessor"],
      ["acceptance_review", {verdict: "accept", findings: []}, "intent", "acceptance-reviewer"],
      ["research_evidence", "No external facts.", "research", "researcher"],
      ["source_verification", {claims: [], unchecked: []}, "research", "source-verifier"],
      ["design_alternative", "Design A", "design", "designer-a"], ["design_alternative", "Design B", "design", "designer-b"],
      ["design_review", {verdict: "accept", findings: []}, "design-review", "design-a-reviewer"],
      ["design_review", {verdict: "accept", findings: []}, "design-review", "design-b-reviewer"],
    ] as const) await publish(kind, content, stage, role);
    await h.adminDb().execute(sql`UPDATE project.ccc_planning_runs SET state='running' WHERE run_id=${runId}`);
    return { run, context, stages, deps, opens, publish, artifacts, ledger, setOracle: (next: CccPlanningOracleGateResult) => { oracle = next; }, setScript: (next: Script) => { script = next; }, disposed: () => disposed };
  }


  async function cleanScript(open: Open): ReturnType<Script> {
    if (open.roleId === "spec-author") return [{kind: "requirement_map", content: requirementMap}, {kind: "final_prd", content: renderCccPlanningFinalPrd({requirementMap, verifierBundle: bundle}).toString()}, {kind: "technical_annex", content: renderCccPlanningTechnicalAnnex({taskPlan: plan}).toString()}];
    if (open.roleId === "execution-planner") return [{kind: "task_plan", content: plan}, {kind: "routing_plan", content: routing}];
    if (open.roleId === "verifier-author") return [{kind: "verifier_bundle", content: bundle}];
    return {verdict: "accept", findings: []};
  }
  async function throughVerifier(f: Awaited<ReturnType<typeof seed>>) {
    for (const stage of ["spec", "plan", "verifier"] as const) expect((await f.stages[stage](f.context(stage))).kind).toBe("committed");
  }
  it("ST2 authors publish validated native artifacts and replay spends no additional calls", async () => {
    const f = await seed(); await throughVerifier(f);
    const count = f.opens.length;
    await throughVerifier(f);
    expect(f.opens).toHaveLength(count);
    expect((await f.ledger.inspectCccPlanningRun(f.run.runId)).budgets.planning.spent).toBe(count);
    expect(f.disposed()).toBe(count);
  });
  it("ST2 G4 rejects an inadmissible graph before reserving any product or technical critic call", async () => {
    const f = await seed(); await throughVerifier(f);
    const bad = structuredClone(plan); (bad.tasks[0]!.dependencyTaskIds as string[]).push("MISSING");
    await f.publish("task_plan", bad, "repair", "execution-planner");
    const before = (await f.ledger.inspectCccPlanningRun(f.run.runId)).budgets.planning.spent;
    expect(await f.stages.review(f.context("review"))).toMatchObject({kind: "rejected", code: "CCC_PLANNING_GRAPH_INADMISSIBLE"});
    expect((await f.ledger.inspectCccPlanningRun(f.run.runId)).budgets.planning.spent).toBe(before);
    expect(f.opens.some(o => o.stageId === "review")).toBe(false);
  });
  it("ST2 first acceptance seals G0-G5 and native spec_ready without a repair chunk", async () => {
    const f = await seed(); await throughVerifier(f);
    expect((await f.stages.review(f.context("review"))).kind).toBe("committed");
    expect((await f.stages.repair(f.context("repair"))).kind).toBe("skipped");
    expect((await f.stages.specready(f.context("specready"))).kind).toBe("committed");
    const s = await f.ledger.inspectCccPlanningRun(f.run.runId);
    expect(s.state).toBe("spec_ready"); expect(s.counters.repairChunksUsed).toBe(0);
    const rec = (await f.artifacts.listCccPlanningArtifacts(f.run.planningTaskId)).find(r => r.envelope.kind === "spec_ready")!;
    const ready = JSON.parse((await f.artifacts.readCccPlanningArtifact(f.run.planningTaskId, rec.key))!.text);
    expect(ready.gates.map((g: {gate: string})=>g.gate)).toEqual(["G0", "G1", "G2", "G3", "G4", "G5"]);
    expect(ready.campaignAdmission).toBe("pending"); expect(ready.repositoryMutation).toBe("none");
  });
  it("ST2 a newer spec-ready revision cannot re-seal old model output", async () => {
    const f = await seed(); await throughVerifier(f);
    await f.stages.review(f.context("review")); await f.stages.specready(f.context("specready"));
    const rec = (await f.artifacts.listCccPlanningArtifacts(f.run.planningTaskId)).find(r => r.envelope.kind === "spec_ready")!;
    const ready = JSON.parse((await f.artifacts.readCccPlanningArtifact(f.run.planningTaskId, rec.key))!.text);
    await expect(verifyCccPlanningSpecReadyClosure({ run: { ...f.run, revision: 2 }, value: { ...ready, runRevision: 2 }, artifacts: f.artifacts }))
      .rejects.toMatchObject({ code: "CCC_PLANNING_REVIEWED_BYTES_DRIFT" });
  });
  it("ST2 rejects unresolved blocking objections and never seals an unreviewed candidate", async () => {
    const f = await seed(); await throughVerifier(f);
    await f.publish("objection", {stageId: "design-review", reviewerRoleId: "design-a-reviewer", severity: "blocking", ref: {kind: "counterexample", text: "No output"}, summary: "Missing output", reviewedRef: (await f.artifacts.listCccPlanningArtifacts(f.run.planningTaskId)).filter(r=>r.envelope.kind === "design_alternative").map(r=>({artifactKey:r.key,digest:r.envelope.outputDigest}))[0]!}, "design-review");
    expect(await f.stages.review(f.context("review"))).toMatchObject({kind: "rejected", code: "CCC_PLANNING_OBJECTION_UNRESOLVED"});
    expect(await f.stages.specready(f.context("specready"))).toMatchObject({kind: "rejected", code: "CCC_PLANNING_OBJECTION_UNRESOLVED"});
    expect((await f.artifacts.listCccPlanningArtifacts(f.run.planningTaskId)).some(r=>r.envelope.kind === "spec_ready")).toBe(false);
  });
  function rejection(): CccReviewVerdict { return {verdict: "reject", findings: [{severity: "blocking", ref: {kind: "counterexample", text: "Empty input"}, summary: "Handle empty input"}]}; }
  async function repairScript(f: Awaited<ReturnType<typeof seed>>, open: Open): ReturnType<Script> {
    const output = await cleanScript(open);
    if (open.roleId !== "spec-author" || open.stageId !== "repair" || !Array.isArray(output)) return output;
    const decisions: Submission[] = [];
    for (const ref of open.inputs) {
      const a = await f.artifacts.readCccPlanningArtifact(f.run.planningTaskId, ref.artifactKey);
      if (a?.record.envelope.kind === "objection") decisions.push({kind: "decision_record", content: {objectionKey: ref.artifactKey,
        proposal: "Repair the candidate", evidence: [], objection: "Handle empty input", discriminatingObservation: "Independent review of the corrected candidate", disposition: "accepted", remainingUncertainty: "None"}});
    }
    return [...output, ...decisions];
  }
  it("ST2 rejection claims native inherited author repairs and fresh critic nodes then re-reviews the repaired closure", async () => {
    const f = await seed(); await throughVerifier(f);
    f.setScript(async open => open.roleId === "product-adversary" && !open.lineageId.includes(":rv") ? rejection() : repairScript(f, open));
    expect((await f.stages.review(f.context("review"))).kind).toBe("committed");
    const before = await f.ledger.inspectCccPlanningRun(f.run.runId);
    expect(before.counters.repairChunksUsed).toBe(1);
    const receipts = (await f.artifacts.listCccPlanningArtifacts(f.run.planningTaskId)).filter(r=>r.envelope.kind === "budget_receipt");
    const receipt = JSON.parse((await f.artifacts.readCccPlanningArtifact(f.run.planningTaskId, receipts[0]!.key))!.text);
    expect(receipt.claim.lineages.filter((l: {kind:string})=>l.kind === "author-repair").every((l:{inheritedDispatchAttempts:number})=>l.inheritedDispatchAttempts === 1)).toBe(true);
    expect(receipt.claim.lineages.filter((l: {kind:string})=>l.kind === "review-node").every((l:{inheritedDispatchAttempts:number})=>l.inheritedDispatchAttempts === 0)).toBe(true);
    expect((await f.stages.repair(f.context("repair"))).kind).toBe("committed");
    expect((await f.stages.specready(f.context("specready"))).kind).toBe("committed");
    const critics = f.opens.filter(o=>o.stageId === "review" && o.lineageId.includes(":rv"));
    expect(critics.map(o=>o.lineageId).sort()).toEqual(["review:product-adversary:rv1", "review:technical-critic:rv1"]);
    for (const critic of critics) for (const ref of critic.inputs) {
      const a = await f.artifacts.readCccPlanningArtifact(f.run.planningTaskId, ref.artifactKey);
      expect(["product_review","technical_review","adjudication","objection"].includes(a!.record.envelope.kind)).toBe(false);
    }
    const calls = f.opens.length;
    await f.stages.repair(f.context("repair")); await f.stages.specready(f.context("specready"));
    expect(f.opens).toHaveLength(calls);
  });
  it("ST2 two stagnant re-reviews fail before any third author repair is claimed", async () => {
    const f = await seed(); await throughVerifier(f);
    f.setScript(async open => open.roleId === "product-adversary" ? rejection() : repairScript(f, open));
    await f.stages.review(f.context("review"));
    expect(await f.stages.repair(f.context("repair"))).toMatchObject({kind:"rejected", code:"CCC_PLANNING_REVIEW_STAGNATED"});
    const status = await f.ledger.inspectCccPlanningRun(f.run.runId);
    expect(status.counters).toMatchObject({repairChunksUsed: 2, reviewEpochs: 3, stagnantEpochs: 2});
  });
  it("ST2 the shared native epoch admits four fresh critic nodes and refuses the fifth chunk", async () => {
    const f = await seed(); await throughVerifier(f);
    for (let k=1;k<=4;k++) {
      const claim = await f.ledger.claimCccPlanningRepairChunk({runId:f.run.runId, source:"planning-rejection", candidateDigest:sha(`candidate-${k}`), repairAuthors: [], reReviewers:["technical-critic"], fence:f.context("review").fence});
      expect(claim.chunkOrdinal).toBe(k); expect(claim.lineages[0]!.inheritedDispatchAttempts).toBe(0);
      await runCccPlanningStageRole(f.context("review"), {promptFor:async()=>"review"}, {roleId:"technical-critic", inputs:[], lineageId:claim.lineages[0]!.lineageId});
    }
    await expect(f.ledger.claimCccPlanningRepairChunk({runId:f.run.runId, source:"planning-rejection", candidateDigest:sha("candidate-5"), repairAuthors:[], reReviewers:["technical-critic"], fence:f.context("review").fence})).rejects.toMatchObject({code:"CCC_PLANNING_REPAIR_EXHAUSTED"});
    const status=await f.ledger.inspectCccPlanningRun(f.run.runId); expect(status.counters.repairChunksUsed).toBe(4);
    expect(f.opens.filter(o=>o.roleId === "technical-critic")).toHaveLength(4);
    expect(status.budgets.planning.spent).toBe(f.opens.length);
  });
  it("ST2 a repairing author inherits attempts and its third repair is refused before chunk four", async () => {
    const f=await seed(); await throughVerifier(f);
    for(let k=1;k<=2;k++) {
      const claim=await f.ledger.claimCccPlanningRepairChunk({runId:f.run.runId,source:"planning-rejection",candidateDigest:sha(`author-${k}`),repairAuthors:["spec-author"],reReviewers:[],fence:f.context("repair").fence});
      expect(claim.lineages[0]!.inheritedDispatchAttempts).toBe(k);
      await runCccPlanningStageRole(f.context("repair"),{promptFor:async()=>"repair"},{roleId:"spec-author",inputs:[],lineageId:claim.lineages[0]!.lineageId});
    }
    await expect(f.ledger.claimCccPlanningRepairChunk({runId:f.run.runId,source:"planning-rejection",candidateDigest:sha("author-3"),repairAuthors:["spec-author"],reReviewers:[],fence:f.context("repair").fence})).rejects.toMatchObject({code:"CCC_PLANNING_DISPATCH_CAP"});
    expect((await f.ledger.inspectCccPlanningRun(f.run.runId)).counters.repairChunksUsed).toBe(2);
  });
  it("ST2 G5 rejects a non-discriminating oracle after bounded native verifier repairs", async () => {
    const f=await seed(); await f.stages.spec(f.context("spec")); await f.stages.plan(f.context("plan"));
    f.setOracle({kind:"rejected",code:"CCC_PLANNING_ORACLE_CONTROL_FAILED",observations:[]});
    expect(await f.stages.verifier(f.context("verifier"))).toMatchObject({kind:"rejected",code:"CCC_PLANNING_ORACLE_CONTROL_FAILED"});
    expect((await f.ledger.inspectCccPlanningRun(f.run.runId)).counters.repairChunksUsed).toBe(2);
    expect(f.opens.filter(o=>o.roleId === "verifier-author")).toHaveLength(3);
    expect(f.opens.some(o=>o.roleId === "verifier-auditor")).toBe(false);
  });
  it("ST2 native build mode moves through spec_ready to importing without a campaign import", async () => {
    const f=await seed("build"); await throughVerifier(f); await f.stages.review(f.context("review"));
    expect((await f.stages.specready(f.context("specready"))).kind).toBe("committed");
    const status=await f.ledger.inspectCccPlanningRun(f.run.runId); expect(status.state).toBe("importing"); expect(status.import).toBeNull();
  });

  it("ST2 spec_ready replay rejects a newer unreviewed specification version", async () => {
    const f=await seed(); await throughVerifier(f); await f.stages.review(f.context("review")); await f.stages.specready(f.context("specready"));
    await f.publish("final_prd", "Unreviewed replacement", "repair", "spec-author");
    expect(await f.stages.specready(f.context("specready"))).toMatchObject({kind:"rejected",code:"CCC_PLANNING_REVIEWED_BYTES_DRIFT"});
  });
  it("ST2 rejects a replayed critic verdict that contains an extra previous-review input", async () => {
    const f=await seed(); await throughVerifier(f);
    const candidate=await inspectCccPlanningCandidate(f.context("review"), f.deps);
    const inputs=candidate.refs.filter(r=>r.artifactKey !== candidate.reviewed.oracleAudit.record.key);
    const old=(await f.artifacts.listCccPlanningArtifacts(f.run.planningTaskId)).find(r=>r.envelope.kind === "acceptance_review")!;
    await f.publish("product_review",{verdict:"accept",findings:[]},"review","product-adversary",[...inputs,{artifactKey:old.key,digest:old.envelope.outputDigest}]);
    expect(await f.stages.review(f.context("review"))).toMatchObject({kind:"rejected",code:"CCC_PLANNING_REVIEWED_BYTES_DRIFT"});
  });
  it("ST2 sandbox prerequisite failure blocks before auditor spend or repair allocation", async () => {
    const f=await seed(); await f.stages.spec(f.context("spec")); await f.stages.plan(f.context("plan"));
    f.setOracle({kind:"blocked",state:"blocked_prerequisite",code:"CCC_PLANNING_SANDBOX_UNAVAILABLE"});
    expect(await f.stages.verifier(f.context("verifier"))).toMatchObject({kind:"blocked",code:"CCC_PLANNING_SANDBOX_UNAVAILABLE"});
    expect(f.opens.some(o=>o.roleId === "verifier-auditor")).toBe(false);
    expect((await f.ledger.inspectCccPlanningRun(f.run.runId)).counters.repairChunksUsed).toBe(0);
  });
  it("ST2 an auditor rejection is repaired and adjudicated through spec-author decision records", async () => {
    const f=await seed();
    f.setScript(async open=>open.roleId === "verifier-auditor" && !open.lineageId.includes(":rv") ? rejection() : repairScript(f,open));
    await throughVerifier(f);
    expect((await f.stages.review(f.context("review"))).kind).toBe("committed");
    await f.stages.repair(f.context("repair"));
    expect((await f.stages.specready(f.context("specready"))).kind).toBe("committed");
    expect((await f.ledger.inspectCccPlanningRun(f.run.runId)).counters.repairChunksUsed).toBeGreaterThan(0);
  });

  it("ST2 preserves freeform model documents while gating their deterministic structured projection", async () => {
    const f=await seed();
    f.setScript(async open=> {
      const result=await cleanScript(open);
      if(open.roleId !== "spec-author" || !Array.isArray(result)) return result;
      return result.map(s=>s.kind === "final_prd" ? {...s,content:"# Operator requirements\nPrint hello for the user.\n"} : s.kind === "technical_annex" ? {...s,content:"# Technical notes\nUse one small module.\n"} : s);
    });
    await throughVerifier(f);
    expect((await f.stages.review(f.context("review"))).kind).toBe("committed");
    expect((await f.stages.specready(f.context("specready"))).kind).toBe("committed");
    const originals=(await f.artifacts.listCccPlanningArtifacts(f.run.planningTaskId)).filter(r=>r.envelope.kind === "final_prd");
    expect(originals).toHaveLength(1); expect(originals[0]!.envelope.producer).toMatchObject({kind:"model",roleId:"spec-author"});
    expect((await f.artifacts.readCccPlanningArtifact(f.run.planningTaskId,originals[0]!.key))!.text).toBe("# Operator requirements\nPrint hello for the user.\n");
    const records=await f.artifacts.listCccPlanningArtifacts(f.run.planningTaskId);
    const projection=records.find(r=>r.envelope.kind === "source_projection")!;
    expect(projection.envelope.producer.kind).toBe("controller");
    expect(projection.envelope.inputs).toContainEqual({artifactKey:originals[0]!.key,digest:originals[0]!.envelope.outputDigest});
    const readyRecord=records.find(r=>r.envelope.kind === "spec_ready")!;
    const ready=JSON.parse((await f.artifacts.readCccPlanningArtifact(f.run.planningTaskId,readyRecord.key))!.text);
    const projectionRef={artifactKey:projection.key,digest:projection.envelope.outputDigest};
    expect(ready.gates.find((g:{gate:string})=>g.gate === "G4").evidence).toContainEqual(projectionRef);
    expect(ready.closure).toContainEqual(projectionRef);
  });
  it("ST2 G4 fails before any auditor call when a final submitted plan violates ownership", async () => {
    const f=await seed(); await f.stages.spec(f.context("spec")); await f.stages.plan(f.context("plan"));
    const bad=structuredClone(plan); (bad.tasks[0]!.ownedPaths as string[])[0]="test/hello.test.mjs";
    await f.publish("task_plan",bad,"repair","execution-planner");
    expect(await f.stages.verifier(f.context("verifier"))).toMatchObject({kind:"rejected",code:"CCC_PLANNING_GRAPH_INADMISSIBLE"});
    expect(f.opens.filter(o=>["verifier-auditor","product-adversary","technical-critic"].includes(o.roleId))).toHaveLength(0);
  });

  it("ST2 a crash after spec_ready publication resumes the one-way repair-epoch close", async () => {
    const f=await seed(); await throughVerifier(f); await f.stages.review(f.context("review"));
    const ctx=f.context("specready");
    await expect(f.stages.specready({...ctx,ledger:{...ctx.ledger,closeCccPlanningRepairEpoch:async()=>{throw new Error("after-publication-crash");}}})).rejects.toThrow("after-publication-crash");
    expect((await f.stages.specready(ctx)).kind).toBe("committed");
    expect((await f.ledger.inspectCccPlanningRun(f.run.runId)).counters.repairEpochState).toBe("closed");
  });

  it("ST2 forwards the owning signal through verifier preparation and the oracle", async () => {
    const f=await seed(); await f.stages.spec(f.context("spec")); await f.stages.plan(f.context("plan"));
    const ctx=f.context("verifier"); const prepare=f.deps.prepareVerifier!; const oracle=f.deps.runOracleGate!;
    const seen: AbortSignal[]=[];
    const stages=createCccPlanningBackStages({...f.deps,
      prepareVerifier: async input=>{seen.push(input.signal!); return prepare(input);},
      runOracleGate: async input=>{seen.push(input.signal!); return oracle(input);},
    });
    expect((await stages.verifier(ctx)).kind).toBe("committed");
    expect(seen).toHaveLength(2); for(const signal of seen) expect(signal).toBe(ctx.signal);
  });

  it("ST2 cancellation awaits the registered oracle child and forbids passing publication", async () => {
    const f=await seed(); await f.stages.spec(f.context("spec")); await f.stages.plan(f.context("plan"));
    const controller=new AbortController(); const reason=new Error("verifier lease lost");
    const ctx={...f.context("verifier"),signal:controller.signal};
    let ready!:()=>void; const spawned=new Promise<void>(resolve=>{ready=resolve;});
    let finish!:()=>void; const exited=new Promise<void>(resolve=>{finish=resolve;});
    let stopped=false; const kill=vi.fn(()=>{stopped=true;});
    const stages=createCccPlanningBackStages({...f.deps,runOracleGate:async input=>{
      input.onSpawn?.({pid:123,pgid:123,kill,waitExit:async()=>{await exited; return {code:null,signal:"SIGTERM"};}} as Parameters<NonNullable<typeof input.onSpawn>>[0]);
      ready(); await exited; return f.deps.runOracleGate!(input);
    }});
    const outcome=stages.verifier(ctx).catch((error:unknown)=>error); await spawned;
    controller.abort(reason);
    let settled=false; const cancellation=ctx.descendants.cancelAll(reason).then(()=>{settled=true;});
    await Promise.resolve(); await Promise.resolve();
    const stoppedBeforeExit=stopped; const settledBeforeExit=settled;
    finish(); await cancellation; const result=await outcome;
    expect(stoppedBeforeExit).toBe(true); expect(settledBeforeExit).toBe(false); expect(result).toBe(reason);
    const records=await f.artifacts.listCccPlanningArtifacts(f.run.planningTaskId);
    expect(records.some(record=>["oracle_observation","oracle_review","verifier_audit"].includes(record.envelope.kind))).toBe(false);
    expect(f.opens.some(open=>open.roleId === "verifier-auditor")).toBe(false);
    expect((await f.ledger.inspectCccPlanningRun(f.run.runId)).counters.repairChunksUsed).toBe(0);
  });

});
