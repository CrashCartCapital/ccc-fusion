import { canonicalCccPrdJson, CccPlanningRefusal, computeCccPlanningClosureDigest, validateCccPlanningAcceptanceCasesV1,
  type CccPlanningAcceptanceCasesV1, type CccPlanningAdjudicationV1, type CccPlanningArtifactRef,
  type CccPlanningRequirementMapV1, type CccPlanningTaskPlanV1, type CccPlanningVerifierBundleV1, type CccReviewVerdict } from "@fusion/core";
import { runCccPlanningG4 } from "../gates.js";
import { publishCccPlanningSourceProjection } from "../source-projection.js";
import { buildCccPlanningAuthoringProposal } from "../proposal.js";
import type { CccPlanningStageContext, CccPlanningStageFn } from "../ports.js";
import { validateCccPlanningPlanArtifacts } from "./plan.js";
import { cccPlanningArtifactRef, cccPlanningSha256, listCccPlanningStageArtifacts, parseCccPlanningArtifactJson,
  publishCccPlanningControllerArtifact, publishCccPlanningVerdictObjections, runCccPlanningStageRole,
  assertCccPlanningArtifactInputs, settleCccPlanningStageBranches, type CccPlanningStageArtifact } from "./shared.js";
import { cccPlanningInputsContain, cccPlanningUnresolvedObjections, currentCccPlanningArtifact, validateCccPlanningSpecArtifacts, withCccPlanningStage } from "./spec.js";
import { readCccPlanningVerifierAudit, type CccPlanningBackStageDeps } from "./verifier.js";
import { readCccPlanningOperatorAnswers } from "../request-context.js";

export type CccPlanningRepairClaim = Awaited<ReturnType<CccPlanningStageContext["ledger"]["claimCccPlanningRepairChunk"]>>;
export type CccPlanningRepairReceipt = Readonly<{ schema: "ccc-planning.repair-receipt.v1"; candidateDigest: string;
  adjudication: CccPlanningArtifactRef; claim: CccPlanningRepairClaim }>;

/** Candidate selection, deterministic source/graph/proof checks and G3 happen before a critic can reserve a call. */
export async function inspectCccPlanningDraft(ctx: CccPlanningStageContext, deps: CccPlanningBackStageDeps) {
  const values = await listCccPlanningStageArtifacts(ctx);
  const [requirementMap, finalPrd, technicalAnnex] = validateCccPlanningSpecArtifacts(values);
  const [taskPlan, routingPlan] = validateCccPlanningPlanArtifacts(values);
  const originalRequest = currentCccPlanningArtifact(values, "original_request");
  const acceptanceCases = currentCccPlanningArtifact(values, "acceptance_cases", "intent-assessor");
  const verifierBundle = currentCccPlanningArtifact(values, "verifier_bundle", "verifier-author");
  const cases = parseCccPlanningArtifactJson<CccPlanningAcceptanceCasesV1>(acceptanceCases);
  const caseProblems = validateCccPlanningAcceptanceCasesV1(cases);
  if (caseProblems.length) throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_ENVELOPE_INVALID", caseProblems.join("; "));
  const facts = await deps.admissionFacts(ctx);
  if (facts.targetRepository.path !== (await deps.resolveTarget(ctx)).targetRoot)
    throw new CccPlanningRefusal("CCC_PLANNING_REVIEWED_BYTES_DRIFT", "admission facts do not match target custody");

  const map = parseCccPlanningArtifactJson<CccPlanningRequirementMapV1>(requirementMap);
  const plan = parseCccPlanningArtifactJson<CccPlanningTaskPlanV1>(taskPlan);
  const bundle = parseCccPlanningArtifactJson<CccPlanningVerifierBundleV1>(verifierBundle);
  const operatorAnswers = await readCccPlanningOperatorAnswers(ctx, acceptanceCases);
  const { sources, projection } = await publishCccPlanningSourceProjection(ctx, { facts, parents: { originalRequest, requirementMap, taskPlan, verifierBundle, finalPrd, technicalAnnex }, operatorAnswers });
  const proposal = buildCccPlanningAuthoringProposal({ sources, requirementMap: map, taskPlan: plan, verifierBundle: bundle, facts });
  const diagnostics = runCccPlanningG4({ taskPlan: plan, proposal, sources, acceptanceCases: cases, requirementMap: map,
    requestArtifactDigest: originalRequest.record.envelope.outputDigest, verifierBundle: bundle });
  const unresolved = cccPlanningUnresolvedObjections(values);
  const reviewed = { originalRequest, acceptanceCases, requirementMap, finalPrd, technicalAnnex, taskPlan, routingPlan, verifierBundle };
  const refs = [...Object.values(reviewed).map(cccPlanningArtifactRef), ...operatorAnswers.map((answer) => answer.ref), projection];
  return { values, reviewed, refs, projection, diagnostics: [...diagnostics, ...unresolved], candidateDigest: computeCccPlanningClosureDigest(refs) };
}

export async function inspectCccPlanningCandidate(ctx: CccPlanningStageContext, deps: CccPlanningBackStageDeps) {
  const draft = await inspectCccPlanningDraft(ctx, deps);
  const oracleAudit = readCccPlanningVerifierAudit(draft.values, draft.reviewed.verifierBundle);
  if (!oracleAudit) throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_INPUT_UNPUBLISHED", "G5 audit of the current verifier is missing");
  const reviewed = { ...draft.reviewed, oracleAudit };
  const refs = [...draft.refs, cccPlanningArtifactRef(oracleAudit)];
  return { ...draft, reviewed, refs, candidateDigest: computeCccPlanningClosureDigest(refs) };
}

export function currentCccPlanningAdjudication(values: readonly CccPlanningStageArtifact[], candidate: readonly CccPlanningArtifactRef[]): CccPlanningStageArtifact | undefined {
  const digest = computeCccPlanningClosureDigest(candidate);
  return values.filter((v) => v.record.envelope.kind === "adjudication" && v.record.envelope.status === "complete")
    .sort((a, b) => b.record.envelope.version - a.record.envelope.version).find((v) =>
      computeCccPlanningClosureDigest(parseCccPlanningArtifactJson<CccPlanningAdjudicationV1>(v).candidate) === digest);
}

export function createCccPlanningReviewStage(deps: CccPlanningBackStageDeps, claim?: CccPlanningRepairClaim): CccPlanningStageFn {
  return async (stageCtx) => {
    const ctx = withCccPlanningStage(stageCtx, "review");
    let inspected: Awaited<ReturnType<typeof inspectCccPlanningCandidate>>;
    try { inspected = await inspectCccPlanningCandidate(ctx, deps); }
    catch (error) {
      if (error instanceof CccPlanningRefusal && ["CCC_PLANNING_GRAPH_INADMISSIBLE", "CCC_PLANNING_ROUTE_NOT_ADMITTED", "CCC_PLANNING_REVIEWED_BYTES_DRIFT"].includes(error.code)) return { kind: "rejected", code: error.code };
      throw error;
    }
    if (inspected.diagnostics.length) return { kind: "rejected", code: inspected.diagnostics[0]!.code };
    const { values, reviewed, refs, candidateDigest } = inspected;
    let adjudicationArtifact = currentCccPlanningAdjudication(values, refs);
    let adjudication: CccPlanningAdjudicationV1;
    if (adjudicationArtifact) adjudication = parseCccPlanningArtifactJson(adjudicationArtifact);
    else {
      // No prior critic verdict, objection, adjudication or audit is in either critic's packet.
      const inputs = refs.filter((r) => r.artifactKey !== reviewed.oracleAudit.record.key);
      const results = await settleCccPlanningStageBranches((["product-adversary", "technical-critic"] as const).map(async (roleId) => {
        const kind = roleId === "product-adversary" ? "product_review" : "technical_review";
        const previous = values.find((v) => v.record.envelope.kind === kind && v.record.envelope.producer.roleId === roleId
          && cccPlanningInputsContain(v, inputs));
        const lineage = claim?.lineages.find((l) => l.roleId === roleId && l.kind === "review-node");
        const result = previous ? { submitted: [previous], verdict: parseCccPlanningArtifactJson<CccReviewVerdict>(previous) }
          : await runCccPlanningStageRole(ctx, deps, { roleId, inputs, ...(lineage ? { lineageId: lineage.lineageId } : {}) });
        const review = currentCccPlanningArtifact(result.submitted, kind, roleId);
        assertCccPlanningArtifactInputs(review, inputs);
        const verdict = result.verdict;
        if (!verdict || !["accept", "reject"].includes(verdict.verdict)) throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_ENVELOPE_INVALID", "critic did not submit a valid verdict");
        const objections = await publishCccPlanningVerdictObjections(ctx, verdict, roleId, reviewed.finalPrd, [...inputs, cccPlanningArtifactRef(review)]);
        return { review, verdict, objections };
      }));
      const blockingFindings = results.reduce((n, r) => n + Math.max(r.verdict.verdict === "reject" ? 1 : 0, r.verdict.findings.filter((f) => f.severity === "blocking").length), 0);
      const epoch = await ctx.ledger.recordCccPlanningReviewEpoch({ runId: ctx.run.runId, fence: ctx.fence,
        epochDigest: cccPlanningSha256(canonicalCccPrdJson({ candidateDigest, reviews: results.map((r) => cccPlanningArtifactRef(r.review)) })), blockingFindings });
      if (epoch.stop) return { kind: "rejected", code: "CCC_PLANNING_REVIEW_STAGNATED" };
      adjudication = { schema: "ccc-planning.adjudication.v1", epoch: epoch.reviewEpochs, candidate: refs,
        reviews: results.map((r) => cccPlanningArtifactRef(r.review)), objections: results.flatMap((r) => r.objections), blockingFindings,
        verdict: blockingFindings === 0 ? "approve" : "repair", approved: blockingFindings === 0 ? {
          finalPrd: cccPlanningArtifactRef(reviewed.finalPrd), technicalAnnex: cccPlanningArtifactRef(reviewed.technicalAnnex), taskPlan: cccPlanningArtifactRef(reviewed.taskPlan) } : null };
      const ref = await publishCccPlanningControllerArtifact(ctx, { kind: "adjudication", slot: "adjudication", version: epoch.reviewEpochs,
        contentSchema: adjudication.schema, content: { type: "json", value: adjudication }, inputs: [...refs, ...adjudication.reviews, ...adjudication.objections] });
      adjudicationArtifact = (await listCccPlanningStageArtifacts(ctx)).find((v) => v.record.key === ref.artifactKey)!;
    }
    if (adjudication.verdict === "approve") return { kind: "committed", artifactKeys: [adjudicationArtifact.record.key] };
    if (adjudication.verdict !== "repair") return { kind: "rejected", code: "CCC_PLANNING_REVIEW_REJECTED" };
    try {
      // Both specification documents and downstream plan/verifier are regenerated as one dependency-ordered chunk.
      const next = await ctx.ledger.claimCccPlanningRepairChunk({ runId: ctx.run.runId, source: "planning-rejection", candidateDigest,
        repairAuthors: ["spec-author", "execution-planner", "verifier-author"], reReviewers: ["product-adversary", "technical-critic", "verifier-auditor"], fence: ctx.fence });
      const receipt: CccPlanningRepairReceipt = { schema: "ccc-planning.repair-receipt.v1", candidateDigest,
        adjudication: cccPlanningArtifactRef(adjudicationArtifact), claim: next };
      const ref = await publishCccPlanningControllerArtifact(ctx, { kind: "budget_receipt", slot: `repair${next.chunkOrdinal}`,
        contentSchema: receipt.schema, content: { type: "json", value: receipt }, inputs: [cccPlanningArtifactRef(adjudicationArtifact)] });
      return { kind: "committed", artifactKeys: [adjudicationArtifact.record.key, ref.artifactKey] };
    } catch (error) {
      if (!(error instanceof CccPlanningRefusal)) throw error;
      if (error.code === "CCC_PLANNING_PLANNING_FIT_INSUFFICIENT") return { kind: "blocked", state: "budget_exhausted", code: error.code };
      if (["CCC_PLANNING_REPAIR_EXHAUSTED", "CCC_PLANNING_DISPATCH_CAP", "CCC_PLANNING_REPAIR_EPOCH_CLOSED"].includes(error.code)) return { kind: "rejected", code: error.code };
      throw error;
    }
  };
}
