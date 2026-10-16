import { createHash } from "node:crypto";
import { canonicalCccPrdJson } from "../ccc-prd/contract.js";
import type { CccCampaignProofAttempt } from "../ccc-campaign/types.js";
import { computeCccPlanningClosureDigest, type CccPlanningArtifactProducer, type CccPlanningArtifactRef } from "./artifacts.js";
import { isCccPlanningArtifactProvenanceAllowed, type CccPlanningProvenanceArtifact } from "./artifact-provenance.js";
import { cccPlanningRole } from "./policy.js";
import { validateCccPlanningAdjudicationV1, validateCccPlanningProofResultsV1, validateCccPlanningSpecReadyV1,
  validateCccPlanningTaskPlanV1, validateCccPlanningVerifierBundleV1, type CccPlanningAdjudicationV1,
  type CccPlanningProofResultsV1, type CccPlanningSpecReadyV1, type CccPlanningTaskPlanV1, type CccPlanningVerifierBundleV1 } from "./schemas.js";
import type { CccPlanningRunCustody } from "./types.js";

export type CccPlanningProofCertificateV1 = Readonly<{
  schema: "ccc-planning.proof-certificate.v1"; proofCertificateId: string;
  projectId: string; runId: string; runRevision: number; importId: string; campaignId: string;
  nativeTaskId: string; candidate: Readonly<{ commit: string; tree: string }>;
  oracleSuiteHash: string; specReady: CccPlanningArtifactRef; proofResults: CccPlanningArtifactRef;
  finalJudgment: CccPlanningArtifactRef; modelRef: CccPlanningArtifactProducer;
  closure: readonly CccPlanningArtifactRef[]; closureDigest: string;
}>;
export type CccPlanningNativeReviewAttempt = Readonly<{
  attemptKey: string; outcome: string; roleId: string; revision: number; modelId: string; turnKey: string; lineageId: string;
  effectiveRoute?: Readonly<{ effectiveModel: string; omniRoute?: unknown }>;
}>;
export type CccPlanningNativeAcceptanceEvidence = Readonly<{
  run: CccPlanningRunCustody; artifacts: ReadonlyMap<string, CccPlanningProvenanceArtifact>;
  campaignId: string; taskMappings: readonly Readonly<{ semanticTaskId: string; nativeTaskId: string }>[];
  proofAttempts: readonly CccCampaignProofAttempt[]; reviewAttempts: readonly CccPlanningNativeReviewAttempt[];
}>;
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const equal = (a: unknown, b: unknown) => canonicalCccPrdJson(a) === canonicalCccPrdJson(b);
const parsed = <T>(a: CccPlanningProvenanceArtifact): T => JSON.parse(a.text) as T;
const ref = (a: CccPlanningProvenanceArtifact): CccPlanningArtifactRef => ({ artifactKey: a.record.key, digest: a.record.envelope.outputDigest });
const HEX = /^[a-f0-9]{64}$/u;
const OID = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u;

export function cccPlanningNativeProofCertificateId(value: Omit<CccPlanningProofCertificateV1, "proofCertificateId">): string {
  const content = { ...value } as Record<string, unknown>;
  delete content.proofCertificateId;
  return `ccc-proof:${sha(canonicalCccPrdJson(content))}`;
}

/** The artifact producer must name one actually settled native model attempt at this revision. */
export function matchCccPlanningNativeReviewAttempt(i: Readonly<{ run: CccPlanningRunCustody;
  producer: CccPlanningArtifactProducer; roleId: "task-reviewer" | "final-judge";
  attempts: readonly CccPlanningNativeReviewAttempt[] }>): CccPlanningNativeReviewAttempt | null {
  try {
    const p = i.producer;
    if (p.kind !== "model" || p.roleId !== i.roleId || !p.attemptRef || !p.routeReceiptDigest || !p.resolvedModel
      || p.requestedModel !== cccPlanningRole(i.roleId).modelId || p.requestedModel !== p.resolvedModel) return null;
    const matches = i.attempts.filter((a) => a.attemptKey === p.attemptRef);
    const m = matches.length === 1 ? matches[0]! : null;
    return m && m.outcome === "committed" && m.roleId === i.roleId && m.revision === i.run.revision
      && m.turnKey === p.instanceId && m.modelId === p.requestedModel && m.effectiveRoute?.effectiveModel === p.resolvedModel
      && !!m.effectiveRoute.omniRoute && sha(canonicalCccPrdJson(m.effectiveRoute.omniRoute)) === p.routeReceiptDigest ? m : null;
  } catch { return null; }
}

/** FNXC:CccPlanningAcceptance 2026-10-16-10:30: A certificate is accepted only from current sealed planning, exact historical provenance, actual successful native proof attempts and observed cross-family reviews. Core owns this decision for both durable transition and completion reads. */
export function validateCccPlanningNativeAcceptance(i: CccPlanningNativeAcceptanceEvidence): CccPlanningProofCertificateV1 | null {
  try {
    const { run, artifacts } = i;
    if (run.mode !== "build" || !run.importId || !["building", "accepted"].includes(run.state)) return null;
    const allowed = (a: CccPlanningProvenanceArtifact, usage: "current-input" | "closure") =>
      isCccPlanningArtifactProvenanceAllowed({ run, value: a, artifacts, usage });
    const exact = (r: CccPlanningArtifactRef): CccPlanningProvenanceArtifact => {
      const a = artifacts.get(r.artifactKey);
      if (!a || a.record.envelope.outputDigest !== r.digest || sha(a.text) !== r.digest) throw new TypeError("artifact bytes drifted");
      return a;
    };
    const closure = (roots: readonly CccPlanningArtifactRef[]): readonly CccPlanningArtifactRef[] => {
      const found = new Map<string, CccPlanningArtifactRef>(); const active = new Set<string>();
      const visit = (r: CccPlanningArtifactRef) => {
        if (active.has(r.artifactKey)) throw new TypeError("cyclic artifact provenance");
        if (found.has(r.artifactKey)) { if (found.get(r.artifactKey)!.digest !== r.digest) throw new TypeError("conflicting artifact refs"); return; }
        const a = exact(r);
        active.add(r.artifactKey); for (const child of a.record.envelope.inputs) visit(child); active.delete(r.artifactKey);
        found.set(r.artifactKey, r);
      };
      for (const r of roots) visit(r);
      // Only an answer reachable in this exact closure can explain a historical question; another stored answer grants no provenance.
      const graph = new Map([...found.keys()].map((key) => [key, artifacts.get(key)!]));
      for (const a of graph.values()) if (!isCccPlanningArtifactProvenanceAllowed({ run, value: a, artifacts: graph, usage: "closure" }))
        throw new TypeError("foreign or stale artifact provenance");
      for (const r of roots) if (!isCccPlanningArtifactProvenanceAllowed({ run, value: exact(r), artifacts: graph, usage: "current-input" }))
        throw new TypeError("stale current artifact input");
      return [...found.values()].sort((a, b) => a.artifactKey < b.artifactKey ? -1 : a.artifactKey > b.artifactKey ? 1 : 0);
    };
    const certificates = [...artifacts.values()].filter((a) => a.record.envelope.kind === "proof_certificate"
      && a.record.envelope.runId === run.runId && a.record.envelope.runRevision === run.revision && a.record.envelope.status === "complete");
    if (certificates.length !== 1) return null;
    const artifact = certificates[0]!; const e = artifact.record.envelope;
    if (!allowed(artifact, "current-input") || e.stageId !== "g8" || e.producer.kind !== "controller" || e.producer.roleId !== "controller") return null;
    const c = parsed<CccPlanningProofCertificateV1>(artifact);
    const keys = ["schema", "proofCertificateId", "projectId", "runId", "runRevision", "importId", "campaignId", "nativeTaskId",
      "candidate", "oracleSuiteHash", "specReady", "proofResults", "finalJudgment", "modelRef", "closure", "closureDigest"];
    if (Object.keys(c).length !== keys.length || keys.some((k) => !Object.hasOwn(c, k))
      || c.schema !== "ccc-planning.proof-certificate.v1" || c.projectId !== run.projectId || c.runId !== run.runId
      || c.runRevision !== run.revision || c.importId !== run.importId || c.campaignId !== i.campaignId || !i.campaignId
      || !i.taskMappings.some((m) => m.nativeTaskId === c.nativeTaskId)
      || !HEX.test(c.oracleSuiteHash) || !HEX.test(c.closureDigest) || !OID.test(c.candidate.commit) || !OID.test(c.candidate.tree)
      || Object.keys(c.candidate).length !== 2 || c.proofCertificateId !== cccPlanningNativeProofCertificateId(c)) return null;
    const actual = closure(e.inputs);
    if (!equal(actual, c.closure) || computeCccPlanningClosureDigest(actual) !== c.closureDigest
      || computeCccPlanningClosureDigest(e.inputs) !== computeCccPlanningClosureDigest([c.specReady, c.proofResults, c.finalJudgment])
      || ![c.specReady, c.proofResults, c.finalJudgment].every((r) => actual.some((a) => equal(a, r)))) return null;
    const stored = new Map(actual.map((r) => [r.artifactKey, exact(r)]));
    const readyArtifact = exact(c.specReady);
    const currentReady = [...artifacts.values()].filter((a) => a.record.envelope.kind === "spec_ready"
      && a.record.envelope.runId === run.runId && a.record.envelope.runRevision === run.revision && a.record.envelope.status === "complete");
    if (currentReady.length !== 1 || !equal(ref(currentReady[0]!), c.specReady)) return null;
    if (readyArtifact.record.envelope.kind !== "spec_ready" || readyArtifact.record.envelope.runRevision !== run.revision
      || readyArtifact.record.envelope.status !== "complete") return null;
    const ready = parsed<CccPlanningSpecReadyV1>(readyArtifact);
    if (validateCccPlanningSpecReadyV1(ready).length || ready.runId !== run.runId || ready.runRevision !== run.revision
      || ready.mode !== run.mode || ready.target.projectId !== run.projectId || ready.verifierBaseline.parent !== ready.target.admittedBase
      || ready.spend.planningCallsIssued > ready.spend.planningAllocation
      || ready.verifierBaseline.files.some((f) => /^(?:src|bin)(?:\/|$)/iu.test(f.path))) return null;
    const reviewed = Object.values(ready.reviewed);
    const readyRoots = [...reviewed, ...ready.gates.flatMap((g) => g.evidence)];
    if (computeCccPlanningClosureDigest(closure(readyRoots)) !== ready.closureDigest
      || computeCccPlanningClosureDigest(readyArtifact.record.envelope.inputs) !== computeCccPlanningClosureDigest(readyRoots)
      || ready.closure.some((r) => stored.get(r.artifactKey)?.record.envelope.outputDigest !== r.digest)
      || computeCccPlanningClosureDigest(ready.closure) !== ready.closureDigest || new Set(ready.closure.map((r) => r.artifactKey)).size !== ready.closure.length
      || new Set(ready.gates.map((g) => g.gate)).size !== 6
      || ready.gates.some((g) => !g.evidence.length || computeCccPlanningClosureDigest(closure(g.evidence)) !== g.inputClosureDigest)) return null;
    const expectedKinds: Record<keyof CccPlanningSpecReadyV1["reviewed"], readonly string[]> = {
      originalRequest: ["original_request"], acceptanceCases: ["acceptance_cases"], requirementMap: ["requirement_map"],
      finalPrd: ["final_prd"], technicalAnnex: ["technical_annex"], taskPlan: ["task_plan"], routingPlan: ["routing_plan"],
      verifierBundle: ["verifier_bundle"], oracleAudit: ["verifier_audit", "oracle_review", "oracle_observation"], finalAdjudication: ["adjudication"],
    };
    for (const [name, r] of Object.entries(ready.reviewed)) {
      const a = exact(r);
      if (!expectedKinds[name as keyof typeof expectedKinds].includes(a.record.envelope.kind) || a.record.envelope.status !== "complete") return null;
    }
    const adjudication = parsed<CccPlanningAdjudicationV1>(exact(ready.reviewed.finalAdjudication));
    if (validateCccPlanningAdjudicationV1(adjudication).length || adjudication.verdict !== "approve" || adjudication.blockingFindings !== 0
      || !equal(adjudication.approved, { finalPrd: ready.reviewed.finalPrd, technicalAnnex: ready.reviewed.technicalAnnex, taskPlan: ready.reviewed.taskPlan })) return null;
    const bundleArtifact = exact(ready.reviewed.verifierBundle); const bundle = parsed<CccPlanningVerifierBundleV1>(bundleArtifact);
    if (validateCccPlanningVerifierBundleV1(bundle).length || c.oracleSuiteHash !== sha(canonicalCccPrdJson(bundle))
      || parsed<{ oracleSuiteHash?: string }>(exact(ready.reviewed.oracleAudit)).oracleSuiteHash !== c.oracleSuiteHash) return null;
    const plan = parsed<CccPlanningTaskPlanV1>(exact(ready.reviewed.taskPlan));
    if (validateCccPlanningTaskPlanV1(plan).length) return null;
    const nativeProofTasks = new Map<string, string>();
    for (const a of stored.values()) {
      if (a.record.envelope.kind !== "proof_results") continue;
      const p = parsed<CccPlanningProofResultsV1>(a);
      if (validateCccPlanningProofResultsV1(p).length || p.results.some((r) => r.state !== "committed" || !r.resultSuccess || r.exitCode !== 0)) return null;
      const f = a.record.envelope.fence;
      if (a.record.envelope.status !== "complete" || a.record.envelope.runRevision !== run.revision || f.kind !== "campaign_work_item_lease"
        || f.runId !== `ccc-prd:${run.importId}`) return null;
      let task: string | undefined;
      for (const result of p.results) {
        const matches = i.proofAttempts.filter((n) => n.attemptKey === result.attemptKey);
        if (matches.length !== 1) return null;
        const n = matches[0]!;
        const candidateAttempts = i.proofAttempts.filter((a) => a.projectId === run.projectId && a.importId === run.importId
          && a.campaignId === c.campaignId && a.taskId === n.taskId && a.proofId === result.proofId && a.phase === p.phase
          && a.sourceCommit === p.sourceCommit && a.sourceTree === p.sourceTree && a.workItemId === f.workItemId
          && a.runId === f.runId && a.workItemAttempt === f.attempt);
        if (candidateAttempts.length !== 1) return null;
        if (n.projectId !== run.projectId || n.importId !== run.importId || n.campaignId !== c.campaignId || n.phase !== p.phase
          || n.sourceCommit !== p.sourceCommit || n.sourceTree !== p.sourceTree || n.proofId !== result.proofId
          || n.workItemId !== f.workItemId || n.runId !== f.runId || n.workItemAttempt !== f.attempt
          || n.state !== "committed" || !n.result?.success || n.result.exitCode !== 0 || !n.terminalEnvelopeSha256
          || !i.taskMappings.some((m) => m.nativeTaskId === n.taskId && m.semanticTaskId === n.semanticTaskId)
          || n.targetRepository !== ready.target.repositoryPath || n.targetBase !== ready.verifierBaseline.predictedCommitOid
          || task !== undefined && task !== n.taskId) return null;
        task = n.taskId;
        if (!equal(result, { proofId: n.proofId, attemptKey: n.attemptKey, state: n.state, resultSuccess: n.result.success,
          exitCode: n.result.exitCode, durationMs: n.result.durationMs, stdoutSha256: n.result.stdoutSha256,
          stderrSha256: n.result.stderrSha256, terminalEnvelopeSha256: n.terminalEnvelopeSha256 })) return null;
      }
      if (!task) return null;
      const semantic = i.taskMappings.find((m) => m.nativeTaskId === task)?.semanticTaskId;
      const expectedProofs = p.phase === "final_integrated" ? bundle.proofs.map((v) => v.id) : plan.tasks.find((t) => t.id === semantic)?.proofIds;
      if (!expectedProofs || !equal([...p.proofIds].sort(), [...expectedProofs].sort())) return null;
      nativeProofTasks.set(a.record.key, task);
    }
    const acceptedVerdict = (a: CccPlanningProvenanceArtifact) => {
      const v = parsed<{ verdict: string; findings: readonly { severity: string }[] }>(a);
      return a.record.envelope.status === "complete" && a.record.envelope.runRevision === run.revision && v.verdict === "accept"
        && Array.isArray(v.findings) && !v.findings.some((f) => f.severity === "blocking");
    };
    const reviewedTasks = new Set<string>();
    for (const a of stored.values()) {
      if (a.record.envelope.kind !== "task_review") continue;
      if (!acceptedVerdict(a) || a.record.envelope.stageId !== "g7") return null;
      const model = matchCccPlanningNativeReviewAttempt({ run, producer: a.record.envelope.producer, roleId: "task-reviewer", attempts: i.reviewAttempts });
      const semantic = model?.lineageId.startsWith("review:") ? model.lineageId.slice(7) : "";
      const mapping = i.taskMappings.filter((m) => m.semanticTaskId === semantic);
      const proofs = a.record.envelope.inputs.map(exact).filter((p) => p.record.envelope.kind === "proof_results");
      if (mapping.length !== 1 || proofs.length !== 1 || parsed<CccPlanningProofResultsV1>(proofs[0]!).phase !== "task"
        || nativeProofTasks.get(proofs[0]!.record.key) !== mapping[0]!.nativeTaskId) return null;
      reviewedTasks.add(semantic);
    }
    if (plan.tasks.some((t) => !reviewedTasks.has(t.id))) return null;
    const judgment = exact(c.finalJudgment); const finalProof = exact(c.proofResults);
    if (judgment.record.envelope.kind !== "final_judgment" || judgment.record.envelope.stageId !== "g8" || !acceptedVerdict(judgment)
      || !equal(c.modelRef, judgment.record.envelope.producer) || finalProof.record.envelope.kind !== "proof_results"
      || !judgment.record.envelope.inputs.some((r) => equal(r, c.proofResults))
      || !judgment.record.envelope.inputs.some((r) => equal(r, c.specReady))) return null;
    const judge = matchCccPlanningNativeReviewAttempt({ run, producer: c.modelRef, roleId: "final-judge", attempts: i.reviewAttempts });
    if (judge?.lineageId !== "judge:final") return null;
    const p = parsed<CccPlanningProofResultsV1>(finalProof);
    return p.phase === "final_integrated" && p.sourceCommit === c.candidate.commit && p.sourceTree === c.candidate.tree
      && nativeProofTasks.get(finalProof.record.key) === c.nativeTaskId ? c : null;
  } catch { return null; }
}
