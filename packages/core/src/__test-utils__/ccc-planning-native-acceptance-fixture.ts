import { createHash } from "node:crypto";
import { canonicalCccPrdJson } from "../ccc-prd/contract.js";
import type { CccCampaignProofAttempt, CccCampaignProofEvidenceV2, CccCampaignProofTerminalEnvelopeV2 } from "../ccc-campaign/types.js";
import { computeCccPlanningClosureDigest, computeCccPlanningEnvelopeIdentityDigest, encodeCccPlanningArtifactKey,
  type CccPlanningArtifactKind, type CccPlanningArtifactProducer, type CccPlanningArtifactRef } from "../ccc-planning/artifacts.js";
import type { CccPlanningProvenanceArtifact } from "../ccc-planning/artifact-provenance.js";
import { cccPlanningNativeProofCertificateId, type CccPlanningNativeAcceptanceEvidence,
  type CccPlanningNativeReviewAttempt, type CccPlanningProofCertificateV1 } from "../ccc-planning/native-acceptance.js";
import type { CccPlanningProofResultsV1, CccPlanningSpecReadyV1, CccPlanningTaskPlanV1, CccPlanningVerifierBundleV1 } from "../ccc-planning/schemas.js";
import type { CccPlanningRunCustody, CccPlanningStageId } from "../ccc-planning/types.js";
import { cccPlanningDecisionId, cccPlanningPolicyDigest } from "../ccc-planning/policy.js";
import type { cccCampaignProofAttempts } from "../postgres/schema/ccc-campaign-proof-attempt.js";
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const ref = (a: CccPlanningProvenanceArtifact): CccPlanningArtifactRef => ({ artifactKey: a.record.key, digest: a.record.envelope.outputDigest });

export function cccPlanningNativeAcceptanceProofRow(n: CccCampaignProofAttempt): typeof cccCampaignProofAttempts.$inferSelect {
  return { projectId: n.projectId, attemptKey: n.attemptKey, controllerToken: n.controllerToken, importId: n.importId, campaignId: n.campaignId,
    taskId: n.taskId, semanticTaskId: n.semanticTaskId, proofId: n.proofId, packetHash: n.packetHash, sidecarHash: n.sidecarHash, bundleHash: n.bundleHash,
    manifestHash: n.manifestHash, campaignBindingHash: n.campaignBindingHash, targetRepository: n.targetRepository, targetBase: n.targetBase,
    sourceCommit: n.sourceCommit, sourceTree: n.sourceTree, definitionSha256: n.definitionSha256, command: n.command, commandSha256: n.commandSha256,
    workItemId: n.workItemId, runId: n.runId, workItemAttempt: n.workItemAttempt, state: n.state, attemptContractVersion: n.attemptContractVersion,
    phase: n.phase ?? null, verifierClosureSha256: n.verifierClosureSha256 ?? null, candidateInputsSha256: n.candidateInputsSha256 ?? null,
    executionToolchainSha256: n.executionToolchainSha256 ?? null, resultSuccess: n.result ? Number(n.result.success) : null, exitCode: n.result?.exitCode ?? null,
    durationMs: n.result?.durationMs ?? null, stdoutSha256: n.result?.stdoutSha256 ?? null, stderrSha256: n.result?.stderrSha256 ?? null,
    stdoutTail: n.result?.stdoutTail ?? null, stderrTail: n.result?.stderrTail ?? null, timedOut: n.result ? Number(n.result.timedOut) : null,
    killed: n.result ? Number(n.result.killed) : null, warnings: n.result ? [...n.result.warnings] : null,
    changedPathsSha256: n.result?.changedPathsSha256 ?? null, negativeControlLabel: n.result?.negativeControlLabel ?? null,
    terminalEnvelope: n.terminalEnvelope ? { ...n.terminalEnvelope } : null, terminalEnvelopeSha256: n.terminalEnvelopeSha256 ?? null,
    proofEvidence: n.proofEvidence ? { ...n.proofEvidence } : null, proofEvidenceSha256: n.proofEvidenceSha256 ?? null,
    createdAt: n.createdAt, updatedAt: n.updatedAt, dispatchedAt: n.dispatchedAt ?? null, settledAt: n.settledAt ?? null };
}

/** Offline native-domain fixture; database tests still own PostgreSQL durability and settlement proof. */
export function createCccPlanningNativeAcceptanceFixture(options: Readonly<{ revision?: number; detachedAnswerProvenance?: boolean; answerProvenance?: boolean;
  run?: CccPlanningRunCustody; campaignId?: string; nativeTaskId?: string; semanticTaskId?: string; target?: string; base?: string;
  baseline?: string; workItemId?: string; leaseOwner?: string; planningItemId?: string;
  emptySpecReady?: boolean; emptyProofResults?: boolean; omitTaskReview?: boolean; unsealedSpecInputs?: boolean; inheritedTechnicalProof?: boolean }> = {}) {
  const run: CccPlanningRunCustody = options.run ?? { kind: "planning", projectId: "p", runId: `ccc-plan:${"a".repeat(24)}`, planningTaskId: "PLAN",
    revision: options.revision ?? 1, state: "building", mode: "build", budgetProfile: "standard", deadlineAt: "2026-10-18T00:00:00.000Z", grantDigest: sha("grant"),
    controlSeq: 0, importId: "import", runtimeDistManifestSha256: sha("runtime") };
  const artifacts = new Map<string, CccPlanningProvenanceArtifact>();
  const campaignId = options.campaignId ?? "campaign"; const nativeTaskId = options.nativeTaskId ?? "FN-1"; const semanticTaskId = options.semanticTaskId ?? "T1";
  const workItemId = options.workItemId ?? "work"; const leaseOwner = options.leaseOwner ?? "owner"; const planningItemId = options.planningItemId ?? "plan-work";
  const target = options.target ?? "/private/tmp/native-acceptance/target"; const base = options.base ?? "b".repeat(40); const commit = "c".repeat(40); const tree = "d".repeat(40);
  const model: CccPlanningArtifactProducer = { kind: "model", roleId: "task-reviewer", instanceId: "review-turn", attemptRef: `${run.runId}:review-attempt`,
    requestedModel: "minimax/MiniMax-M3", resolvedModel: "minimax/MiniMax-M3", routeReceiptDigest: sha(canonicalCccPrdJson({ observed: "receipt" })) };
  const judge: CccPlanningArtifactProducer = { ...model, roleId: "final-judge", instanceId: "judge-turn", attemptRef: `${run.runId}:judge-attempt` };
  function add(kind: CccPlanningArtifactKind, stageId: CccPlanningStageId, slot: string, value: unknown,
    inputs: readonly CccPlanningArtifactRef[] = [], producer: CccPlanningArtifactProducer = { kind: "controller", roleId: "controller", instanceId: "controller" }, revision = run.revision) {
    const text = canonicalCccPrdJson(value); const key = encodeCccPlanningArtifactKey({ runRevision: revision, stageId, slot, version: 1 });
    const envelope = { schema: "ccc-planning.artifact-envelope.v1" as const, artifactKey: key, runId: run.runId, runRevision: revision,
      stageId, slot, version: 1, kind, contentType: "application/json" as const, contentSchema: `ccc-planning.${kind.replaceAll("_", "-")}.v1`, inputs,
      producer, policy: { promptVersion: "none", promptDigest: "none", toolPolicyVersion: "none", toolPolicyDigest: "none" }, outputDigest: sha(text), status: "complete" as const };
    const a: CccPlanningProvenanceArtifact = { text, record: { key, envelope: { ...envelope, identityDigest: computeCccPlanningEnvelopeIdentityDigest(envelope),
      publishedAt: "2026-10-16T00:00:00.000Z", fence: stageId === "admission" ? { kind: "admission" }
        : stageId === "operator" ? { kind: "operator", runRevision: revision, controlSeq: 1 }
        : stageId === "g7" || stageId === "g8" ? { kind: "campaign_work_item_lease", workItemId, runId: `ccc-prd:${run.importId}`, leaseOwner, attempt: 1 }
          : { kind: "work_item_lease", workItemId: planningItemId, runId: run.runId, leaseOwner, attempt: 1 } } } };
    artifacts.set(key, a); return ref(a);
  }
  function closure(roots: readonly CccPlanningArtifactRef[]): readonly CccPlanningArtifactRef[] {
    const found = new Map<string, CccPlanningArtifactRef>();
    const visit = (r: CccPlanningArtifactRef) => { if (found.has(r.artifactKey)) return; found.set(r.artifactKey, r);
      for (const child of artifacts.get(r.artifactKey)!.record.envelope.inputs) visit(child); };
    for (const r of roots) visit(r);
    return [...found.values()].sort((a, b) => a.artifactKey < b.artifactKey ? -1 : a.artifactKey > b.artifactKey ? 1 : 0);
  }
  const originalRequest = add("original_request", "admission", "request", "Print hello", [], undefined, 1);
  let detachedQuestion: CccPlanningArtifactRef | undefined;
  let answer: CccPlanningArtifactRef | undefined;
  if (options.detachedAnswerProvenance || options.answerProvenance) {
    detachedQuestion = add("decision_request", "intent", "question", { schema: "ccc-planning.decision-request.v1", question: "Which output?", options: ["stdout"], context: [] },
      [], { ...model, roleId: "intent-assessor" }, 1);
    answer = add("operator_answer", "operator", "answer", { schema: "ccc-planning.operator-answer.v1", actor: "operator", answer: "stdout",
      decisionId: cccPlanningDecisionId({ revision: 1, questionDigest: detachedQuestion.digest }) }, [detachedQuestion],
    { kind: "operator", roleId: "operator", instanceId: "operator:1" }, 2);
  }
  let technical: CccPlanningArtifactRef | undefined;
  if (options.inheritedTechnicalProof) {
    const authority = add("authority_receipt", "admission", "authority", { schema: "ccc-planning.live-authority-receipt.v1",
      project: { projectId: run.projectId }, mode: run.mode, budgetProfile: run.budgetProfile,
      runtime: { distManifestSha256: run.runtimeDistManifestSha256 }, target: { repositoryRealpath: target, baseCommit: base } }, [], undefined, 1);
    technical = add("tool_fidelity_receipt", "preflight", "fidelity", { schema: "ccc-tool-fidelity.v1", passed: true, preflightSpent: 9,
      nativeTechnicalProof: { schema: "ccc-planning.native-technical-proof.v1", runId: run.runId, authority,
        runtimeDistManifestSha256: run.runtimeDistManifestSha256, grantDigest: run.grantDigest, policyDigest: cccPlanningPolicyDigest(), targetRepository: target, admittedBase: base },
      lineages: ["writer", "critic", "researcher"].map((role) => ({ lineageId: `preflight:${role}`, results: [{ passed: true }, { passed: true }, { passed: true }] })) }, [authority], undefined, 1);
    const value = artifacts.get(technical.artifactKey)!;
    const envelope = { ...value.record.envelope, policy: { ...value.record.envelope.policy,
      toolPolicyVersion: "ccc-planning.native-preflight.v1", toolPolicyDigest: cccPlanningPolicyDigest() } };
    artifacts.set(value.record.key, { ...value, record: { ...value.record, envelope: { ...envelope, identityDigest: computeCccPlanningEnvelopeIdentityDigest(envelope) } } });
  }
  const plan: CccPlanningTaskPlanV1 = { schema: "ccc-planning.task-plan.v1", tasks: [{ id: semanticTaskId, title: "Print", description: "Print hello",
    requirementIds: ["REQ-1"], dependencyTaskIds: [], proofIds: ["answer"], ownedPaths: ["src/answer.mjs"], allowedWriteRoots: ["src/answer.mjs"], protectedActionIds: [] }], edges: [], protectedActions: [] };
  const bundle: CccPlanningVerifierBundleV1 = { schema: "ccc-planning.verifier-bundle.v1", files: [
    { path: "Taskfile.yml", mode: "100644", content: "version: '3'" }, { path: "proof/answer.mjs", mode: "100644", content: "assert.equal(answer(), 'hello')" }],
    proofs: [{ id: "answer", requirementIds: ["REQ-1"], files: ["proof/answer.mjs"], taskfileTask: "verify:answer" }],
    controls: [{ id: "wrong", requirementId: "REQ-1", files: [{ path: "src/answer.mjs", content: "wrong" }] }] };
  const oracleSuiteHash = sha(canonicalCccPrdJson(bundle));
  const reviewed = { originalRequest, acceptanceCases: add("acceptance_cases", "intent", "cases", { schema: "ccc-planning.acceptance-cases.v1",
    cases: [{ id: "AC-1", statement: "Prints hello", requestQuotes: ["Print hello"] }], exclusions: [] }, [originalRequest,
      ...(options.answerProvenance ? [answer!] : detachedQuestion ? [detachedQuestion] : []), ...(technical ? [technical] : [])]),
    requirementMap: add("requirement_map", "spec", "requirements", { requirements: [] }, [originalRequest]),
    finalPrd: add("final_prd", "spec", "prd", { text: "Print hello" }, [originalRequest]), technicalAnnex: add("technical_annex", "spec", "annex", { text: "Use stdout" }, [originalRequest]),
    taskPlan: add("task_plan", "plan", "plan", plan, [originalRequest]), routingPlan: add("routing_plan", "plan", "routes", { routes: [] }, [originalRequest]),
    verifierBundle: add("verifier_bundle", "verifier", "bundle", bundle, [originalRequest]), oracleAudit: add("verifier_audit", "verifier", "audit", { oracleSuiteHash }, [originalRequest]) };
  const finalAdjudication = add("adjudication", "review", "adjudication", { schema: "ccc-planning.adjudication.v1", epoch: 1,
    candidate: [reviewed.finalPrd], reviews: [reviewed.oracleAudit], objections: [], blockingFindings: 0, verdict: "approve",
    approved: { finalPrd: reviewed.finalPrd, technicalAnnex: reviewed.technicalAnnex, taskPlan: reviewed.taskPlan } }, Object.values(reviewed));
  const reviewedAll = { ...reviewed, finalAdjudication }; const planningClosure = closure(Object.values(reviewedAll));
  const person = { name: "Fixture", email: "fixture@example.invalid", date: "2026-10-16T00:00:00Z" };
  const ready: CccPlanningSpecReadyV1 = { schema: "ccc-planning.spec-ready.v1", runId: run.runId, runRevision: run.revision, mode: "build",
    target: { projectId: run.projectId, repositoryPath: target, admittedBase: base }, reviewed: reviewedAll, closure: planningClosure,
    closureDigest: computeCccPlanningClosureDigest(planningClosure), gates: (["G0", "G1", "G2", "G3", "G4", "G5"] as const).map((gate) => ({
      gate, verdict: "pass", evidence: Object.values(reviewedAll), inputClosureDigest: computeCccPlanningClosureDigest(planningClosure) })),
    verifierBaseline: { parent: base, files: bundle.files.map((f) => ({ path: f.path, mode: f.mode, blobOid: "e".repeat(40), sha256: sha(f.content) })),
      treeOid: tree, author: person, committer: person, message: "Verifier", predictedCommitOid: options.baseline ?? commit },
    preparationCompile: { targetKind: "disposable_clone", packetHash: sha("packet"), sidecarHash: sha("sidecar"), bundleHash: sha("bundle"), toolchainDigest: sha("tools"), diagnostics: [] },
    graphAdmission: { graphDigest: sha("graph"), diagnostics: [] }, spend: { planningCallsIssued: 1, planningAllocation: 1536, implementationReserved: 0, reviewProofReserved: 0 },
    campaignAdmission: "pending", repositoryMutation: "none" };
  const specReady = add("spec_ready", "specready", "ready", options.emptySpecReady ? {} : ready, options.unsealedSpecInputs ? [] : Object.values(reviewedAll));
  function nativeAttempt(phase: "task" | "final_integrated"): CccCampaignProofAttempt {
    const evidence: CccCampaignProofEvidenceV2 = { schema: "ccc-prd.proof-evidence.v2", proofId: "answer", phase, sourceCommit: commit, sourceTree: tree,
      passed: true, clauseResults: [{ clauseId: "C1", passed: true }], positiveCaseResults: [{ caseId: "positive", passed: true }], negativeControlResults: [] };
    const result = { success: true, exitCode: 0, durationMs: 10, stdoutSha256: sha(canonicalCccPrdJson(evidence)), stderrSha256: sha(""),
      stdoutTail: canonicalCccPrdJson(evidence), stderrTail: "", timedOut: false, killed: false, warnings: [], changedPathsSha256: sha("paths") };
    const terminalEnvelope: CccCampaignProofTerminalEnvelopeV2 = { schema: "ccc-prd.proof-terminal-envelope.v2", kind: "verified", proofId: "answer", phase,
      sourceCommit: commit, sourceTree: tree, passed: true, evidence, evidenceSha256: sha(canonicalCccPrdJson(evidence)),
      exitCode: result.exitCode, durationMs: result.durationMs, stdoutSha256: result.stdoutSha256, stderrSha256: result.stderrSha256,
      stdoutTail: result.stdoutTail, stderrTail: result.stderrTail, timedOut: false, killed: false, warnings: [], changedPathsSha256: result.changedPathsSha256 };
    return { schema: "ccc-campaign.proof-attempt.v2", attemptContractVersion: "v2", attemptKey: `ccc-proof-attempt-${sha(`${run.runId}:${phase}`)}`,
      controllerToken: "ccc-proof-controller-11111111-1111-4111-8111-111111111111", projectId: run.projectId, importId: run.importId!, campaignId,
      taskId: nativeTaskId, semanticTaskId, proofId: "answer", packetHash: sha("packet"), sidecarHash: sha("sidecar"), bundleHash: sha("bundle"),
      manifestHash: sha("manifest"), campaignBindingHash: sha("binding"), targetRepository: target, targetBase: ready.verifierBaseline.predictedCommitOid, sourceCommit: commit, sourceTree: tree,
      definitionSha256: sha("definition"), command: "task verify:answer", commandSha256: sha("task verify:answer"), workItemId, runId: `ccc-prd:${run.importId}`,
      workItemAttempt: 1, phase, verifierClosureSha256: sha("closure"), candidateInputsSha256: sha("inputs"), executionToolchainSha256: sha("tools"),
      state: "committed", result, terminalEnvelope, terminalEnvelopeSha256: sha(canonicalCccPrdJson(terminalEnvelope)), proofEvidence: evidence,
      proofEvidenceSha256: sha(canonicalCccPrdJson(evidence)), createdAt: "2026-10-16T00:00:00.000Z", updatedAt: "2026-10-16T00:00:00.000Z",
      dispatchedAt: "2026-10-16T00:00:00.000Z", settledAt: "2026-10-16T00:00:00.000Z" };
  }
  const proofAttempts = [nativeAttempt("task"), nativeAttempt("final_integrated")];
  const results = (n: CccCampaignProofAttempt): CccPlanningProofResultsV1 => ({ sourceCommit: commit, sourceTree: tree, proofIds: [n.proofId], phase: n.phase!,
    results: [{ proofId: n.proofId, attemptKey: n.attemptKey, state: "committed", resultSuccess: true, exitCode: 0, durationMs: n.result!.durationMs,
      stdoutSha256: n.result!.stdoutSha256, stderrSha256: n.result!.stderrSha256, terminalEnvelopeSha256: n.terminalEnvelopeSha256! }] });
  const taskProof = add("proof_results", "g7", "proof", results(proofAttempts[0]!), [specReady]);
  const taskReview = add("task_review", "g7", "review", { verdict: "accept", findings: [] }, [specReady, taskProof], model);
  const proofResults = add("proof_results", "g8", "proof", options.emptyProofResults ? {} : results(proofAttempts[1]!), [specReady]);
  const finalJudgment = add("final_judgment", "g8", "judgment", { verdict: "accept", findings: [] }, [specReady, proofResults, ...(options.omitTaskReview ? [] : [taskReview])], judge);
  const roots = [specReady, proofResults, finalJudgment]; const integratedClosure = closure(roots);
  const content: Omit<CccPlanningProofCertificateV1, "proofCertificateId"> = { schema: "ccc-planning.proof-certificate.v1", projectId: run.projectId,
    runId: run.runId, runRevision: run.revision, importId: run.importId!, campaignId, nativeTaskId, candidate: { commit, tree }, oracleSuiteHash,
    specReady, proofResults, finalJudgment, modelRef: judge, closure: integratedClosure, closureDigest: computeCccPlanningClosureDigest(integratedClosure) };
  const certificate = { ...content, proofCertificateId: cccPlanningNativeProofCertificateId(content) };
  const certificateRef = add("proof_certificate", "g8", "certificate", certificate, roots);
  const reviewAttempts: CccPlanningNativeReviewAttempt[] = [model, judge].map((p) => ({ attemptKey: p.attemptRef!, outcome: "committed", roleId: p.roleId,
    revision: run.revision, modelId: p.requestedModel!, turnKey: p.instanceId, lineageId: p.roleId === "final-judge" ? "judge:final" : `review:${semanticTaskId}`,
    effectiveRoute: { effectiveModel: p.resolvedModel!, omniRoute: { observed: "receipt" } } }));
  const evidence: CccPlanningNativeAcceptanceEvidence = { run, artifacts, campaignId, taskMappings: [{ semanticTaskId, nativeTaskId }], proofAttempts, reviewAttempts };
  return { evidence, certificate, certificateRef, specReady, proofResults, finalJudgment, taskReview, taskProof, ready, reviewed: reviewedAll, add, closure };
}
