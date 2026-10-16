import { canonicalCccPrdJson, CccPlanningRefusal, computeCccPlanningClosureDigest,
  type CccPlanningAdjudicationV1, type CccPlanningArtifactRef, type CccPlanningSpecReadyV1, type CccReviewVerdict } from "@fusion/core";
import type { CccPlanningStageContext, CccPlanningStageFn } from "../ports.js";
import { assembleCccPlanningSpecReady, readCccPlanningSpecReady } from "../spec-ready.js";
import { createCccPlanningPlanStage } from "./plan.js";
import { createCccPlanningRepairStage } from "./repair.js";
import { createCccPlanningReviewStage, currentCccPlanningAdjudication, inspectCccPlanningCandidate } from "./review.js";
import { cccPlanningArtifactRef, cccPlanningSha256, listCccPlanningStageArtifacts, parseCccPlanningArtifactJson,
  publishCccPlanningControllerArtifact, requireCccPlanningArtifact } from "./shared.js";
import { cccPlanningUnresolvedObjections, currentCccPlanningArtifact, createCccPlanningSpecStage } from "./spec.js";
import { createCccPlanningVerifierStage, type CccPlanningBackStageDeps, type CccPlanningVerifierAudit } from "./verifier.js";

/** FNXC:CccPlanningSpecReady 2026-10-16-09:30: Spec-ready seals gate evidence and the transitive reviewed closure. Only native state transitions occur here; the public spec completion projection is a separate read concern. */
export function createCccPlanningSpecReadyStage(deps: CccPlanningBackStageDeps): CccPlanningStageFn {
  return async (ctx) => {
    const existing = (await listCccPlanningStageArtifacts(ctx)).find((v) => v.record.envelope.kind === "spec_ready");
    if (existing) {
      const sealed = await readCccPlanningSpecReady({ run: ctx.run, specReady: cccPlanningArtifactRef(existing), artifacts: ctx.artifacts });
      const current = await listCccPlanningStageArtifacts(ctx);
      for (const ref of Object.values(sealed.reviewed)) {
        const old = current.find((v) => v.record.key === ref.artifactKey);
        if (!old) throw new CccPlanningRefusal("CCC_PLANNING_REVIEWED_BYTES_DRIFT", "a sealed reviewed input disappeared");
        const latest = currentCccPlanningArtifact(current, old.record.envelope.kind, old.record.envelope.producer.roleId === "operator" ? undefined : old.record.envelope.producer.roleId);
        if (latest.record.key !== ref.artifactKey || latest.record.envelope.outputDigest !== ref.digest) throw new CccPlanningRefusal("CCC_PLANNING_REVIEWED_BYTES_DRIFT", "a newer unreviewed artifact supersedes spec-ready");
      }
      await ctx.ledger.closeCccPlanningRepairEpoch({ runId: ctx.run.runId, fence: ctx.fence });
      await moveReady(ctx);
      return { kind: "committed", artifactKeys: [existing.record.key] };
    }
    const inspected = await inspectCccPlanningCandidate(ctx, deps);
    if (inspected.diagnostics.length || cccPlanningUnresolvedObjections(inspected.values).length)
      return { kind: "rejected", code: inspected.diagnostics[0]?.code ?? "CCC_PLANNING_OBJECTION_UNRESOLVED" };
    const adjudicationArtifact = currentCccPlanningAdjudication(inspected.values, inspected.refs);
    if (!adjudicationArtifact) throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_INPUT_UNPUBLISHED", "the exact current candidate has no final adjudication");
    const adjudication = parseCccPlanningArtifactJson<CccPlanningAdjudicationV1>(adjudicationArtifact);
    if (adjudication.verdict !== "approve" || adjudication.blockingFindings !== 0) return { kind: "rejected", code: "CCC_PLANNING_REVIEW_REJECTED" };
    const { values, reviewed } = inspected;
    const preflight = requireCccPlanningArtifact(values, "tool_fidelity_receipt", "controller", "preflight");
    if (parseCccPlanningArtifactJson<{ passed: boolean }>(preflight).passed !== true) return { kind: "rejected", code: "CCC_PROVIDER_PIN_DRIFT" };
    const acceptanceReview = requireCccPlanningArtifact(values, "acceptance_review", "acceptance-reviewer", "intent");
    const verdict = parseCccPlanningArtifactJson<CccReviewVerdict>(acceptanceReview);
    if (verdict.verdict !== "accept" || verdict.findings.some((f) => f.severity === "blocking")) return { kind: "rejected", code: "CCC_PLANNING_REVIEW_REJECTED" };
    const evidence: Record<"G0" | "G1" | "G2" | "G3" | "G4" | "G5", readonly CccPlanningArtifactRef[]> = {
      G0: [reviewed.originalRequest, requireCccPlanningArtifact(values, "admission_grant"), requireCccPlanningArtifact(values, "authority_receipt"), preflight].map(cccPlanningArtifactRef),
      G1: [reviewed.acceptanceCases, acceptanceReview].map(cccPlanningArtifactRef),
      G2: [requireCccPlanningArtifact(values, "source_verification"), requireCccPlanningArtifact(values, "research_evidence"),
        requireCccPlanningArtifact(values, "design_review", "design-a-reviewer"), requireCccPlanningArtifact(values, "design_review", "design-b-reviewer")].map(cccPlanningArtifactRef),
      G3: [cccPlanningArtifactRef(adjudicationArtifact), ...values.filter((v) => ["objection", "decision_record"].includes(v.record.envelope.kind)).map(cccPlanningArtifactRef)],
      G4: [...[reviewed.requirementMap, reviewed.finalPrd, reviewed.technicalAnnex, reviewed.taskPlan, reviewed.routingPlan, reviewed.verifierBundle].map(cccPlanningArtifactRef), inspected.projection],
      G5: [cccPlanningArtifactRef(reviewed.oracleAudit)],
    };
    const named = { ...Object.fromEntries(Object.entries(reviewed).map(([k, v]) => [k, cccPlanningArtifactRef(v)])),
      finalAdjudication: cccPlanningArtifactRef(adjudicationArtifact) } as CccPlanningSpecReadyV1["reviewed"];
    const gates = await Promise.all(Object.entries(evidence).map(async ([gate, refs]) => ({ gate: gate as CccPlanningSpecReadyV1["gates"][number]["gate"],
      verdict: "pass" as const, evidence: refs, inputClosureDigest: computeCccPlanningClosureDigest(await ctx.artifacts.resolveCccPlanningInputClosure(ctx.run.planningTaskId, refs)) })));
    const closure = await ctx.artifacts.resolveCccPlanningInputClosure(ctx.run.planningTaskId, [...Object.values(named), ...gates.flatMap((g) => g.evidence)]);
    const status = await ctx.ledger.inspectCccPlanningRun(ctx.run.runId);
    const audit = parseCccPlanningArtifactJson<CccPlanningVerifierAudit>(reviewed.oracleAudit);
    const facts = await deps.admissionFacts(ctx);
    const value = assembleCccPlanningSpecReady({ runId: ctx.run.runId, runRevision: ctx.run.revision, mode: ctx.run.mode,
      target: { projectId: ctx.run.projectId, repositoryPath: facts.targetRepository.path, admittedBase: facts.targetRepository.baseCommit },
      reviewed: named, closure, gates, verifierBaseline: audit.verifierBaseline, preparationCompile: await deps.preparationCompile(ctx, named),
      graphAdmission: { graphDigest: cccPlanningSha256(canonicalCccPrdJson(parseCccPlanningArtifactJson(reviewed.taskPlan))), diagnostics: [] },
      spend: { planningCallsIssued: status.budgets.planning.spent, planningAllocation: status.budgets.planning.allocation, implementationReserved: 0, reviewProofReserved: 0 } });
    const ref = await publishCccPlanningControllerArtifact(ctx, { kind: "spec_ready", slot: "ready", contentSchema: value.schema,
      content: { type: "json", value }, inputs: [...Object.values(named), ...gates.flatMap((g) => g.evidence)].filter((r, n, all) => all.findIndex((a) => a.artifactKey === r.artifactKey) === n) });
    await readCccPlanningSpecReady({ run: ctx.run, specReady: ref, artifacts: ctx.artifacts });
    await ctx.ledger.closeCccPlanningRepairEpoch({ runId: ctx.run.runId, fence: ctx.fence });
    await moveReady(ctx);
    return { kind: "committed", artifactKeys: [ref.artifactKey] };
  };
}

async function moveReady(ctx: CccPlanningStageContext): Promise<void> {
  let state = (await ctx.ledger.inspectCccPlanningRun(ctx.run.runId)).state;
  if (state === "running") { await ctx.ledger.transitionCccPlanningRunState({ runId: ctx.run.runId, from: state, to: "spec_ready", stateCode: null, fence: ctx.fence }); state = "spec_ready"; }
  if (ctx.run.mode === "build" && state === "spec_ready") await ctx.ledger.transitionCccPlanningRunState({ runId: ctx.run.runId, from: state, to: "importing", stateCode: null, fence: ctx.fence });
}

export function createCccPlanningBackStages(deps: CccPlanningBackStageDeps): Readonly<Record<"spec" | "plan" | "verifier" | "review" | "repair" | "specready", CccPlanningStageFn>> {
  const stages = { spec: createCccPlanningSpecStage(deps), plan: createCccPlanningPlanStage(deps), verifier: createCccPlanningVerifierStage(deps),
    review: createCccPlanningReviewStage(deps), repair: createCccPlanningRepairStage(deps), specready: createCccPlanningSpecReadyStage(deps) };
  return Object.freeze(Object.fromEntries(Object.entries(stages).map(([key, stage]) => [key, expectedRefusals(stage)]))) as Readonly<typeof stages>;
}

/** Expected graph, schema and reviewed-closure refusals keep their native failure code. Host-owned fence, control and provider errors retain the host's lifecycle path. */
function expectedRefusals(stage: CccPlanningStageFn): CccPlanningStageFn {
  const expected = new Set(["CCC_PLANNING_GRAPH_INADMISSIBLE", "CCC_PLANNING_ARTIFACT_ENVELOPE_INVALID", "CCC_PLANNING_REVIEWED_BYTES_DRIFT",
    "CCC_PLANNING_ARTIFACT_INPUT_UNPUBLISHED", "CCC_PLANNING_ARTIFACT_DIGEST_MISMATCH", "CCC_PLANNING_ARTIFACT_RUN_MISMATCH"]);
  return async (ctx) => {
    try { return await stage(ctx); }
    catch (error) {
      if (error instanceof CccPlanningRefusal && expected.has(error.code)) return { kind: "rejected", code: error.code };
      throw error;
    }
  };
}
