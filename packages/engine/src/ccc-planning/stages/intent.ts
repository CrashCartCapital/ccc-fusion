import {
  CccPlanningRefusal, cccPlanningDecisionId, validateCccPlanningAcceptanceCasesV1, validateCccPlanningDecisionRequestInputs,
  type CccPlanningAcceptanceCasesV1, type CccReviewVerdict,
} from "@fusion/core";
import type { CccPlanningStageFn } from "../ports.js";
import { cccPlanningRequestSources, resolveCccPlanningRequestQuote } from "../request-context.js";
import {
  assertCccPlanningArtifactInputs, cccPlanningArtifactRef, latestCccPlanningArtifact, listCccPlanningStageArtifacts, parseCccPlanningArtifactJson,
  publishCccPlanningVerdictObjections, requireCccPlanningArtifact, runCccPlanningStageRole,
  type CccPlanningPromptDeps,
} from "./shared.js";

/* FNXC:CccPlanningIntent 2026-10-16-09:18: A question is a durable pause, never a completed intent stage. G1 requires an independent cross-family critic over exact request-derived cases before research may begin. */
export function createCccPlanningIntentStage(deps: CccPlanningPromptDeps): CccPlanningStageFn {
  return async (ctx) => {
    let values = await listCccPlanningStageArtifacts(ctx);
    const request = requireCccPlanningArtifact(values, "original_request", undefined, "admission");
    const answers = values.filter((a) => a.record.envelope.kind === "operator_answer" && a.record.envelope.status === "complete");
    const requestSources = cccPlanningRequestSources([request, ...answers]);
    let cases = latestCccPlanningArtifact(values, "acceptance_cases", "intent-assessor", "intent");
    const question = latestCccPlanningArtifact(values, "decision_request", "intent-assessor", "intent");
    if (!cases && question && question.record.envelope.status === "complete" && answers.length === 0) {
      const problems = validateCccPlanningDecisionRequestInputs(parseCccPlanningArtifactJson(question), question.record.envelope.inputs);
      if (problems.length) throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_ENVELOPE_INVALID", `invalid intent question: ${problems.join("; ")}`);
      assertCccPlanningArtifactInputs(question, [request, ...answers].map(cccPlanningArtifactRef));
      return { kind: "awaiting-intent", decisionId: cccPlanningDecisionId({ revision: ctx.run.revision, questionDigest: question.record.envelope.outputDigest }) };
    }
    if (!cases) {
      const ordinal = question ? 2 : 1;
      const result = await runCccPlanningStageRole(ctx, deps, { roleId: "intent-assessor", inputs: [request, ...answers].map(cccPlanningArtifactRef), nodeAttemptOrdinal: ordinal });
      const decision = latestCccPlanningArtifact(result.submitted, "decision_request", "intent-assessor", "intent");
      cases = latestCccPlanningArtifact(result.submitted, "acceptance_cases", "intent-assessor", "intent");
      if (decision && cases) throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_ENVELOPE_INVALID", "intent must submit cases or one material question, never both");
      if (decision) {
        const problems = validateCccPlanningDecisionRequestInputs(parseCccPlanningArtifactJson(decision), decision.record.envelope.inputs);
        if (problems.length || decision.record.envelope.status !== "complete") throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_ENVELOPE_INVALID", `invalid intent question: ${problems.join("; ")}`);
        assertCccPlanningArtifactInputs(decision, [request, ...answers].map(cccPlanningArtifactRef));
        return { kind: "awaiting-intent", decisionId: cccPlanningDecisionId({ revision: ctx.run.revision, questionDigest: decision.record.envelope.outputDigest }) };
      }
    }
    if (!cases || cases.record.envelope.status !== "complete") throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_INPUT_UNPUBLISHED", "intent assessor did not publish complete acceptance cases");
    assertCccPlanningArtifactInputs(cases, [request, ...answers].map(cccPlanningArtifactRef));
    const content = parseCccPlanningArtifactJson<CccPlanningAcceptanceCasesV1>(cases);
    const problems = validateCccPlanningAcceptanceCasesV1(content);
    if (problems.length) throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_ENVELOPE_INVALID", problems.join("; "));
    for (const entry of [...content.cases, ...content.exclusions]) for (const quote of entry.requestQuotes) {
      const resolution = resolveCccPlanningRequestQuote(requestSources.map((s) => s.text), quote);
      if (resolution.kind !== "resolved") throw new CccPlanningRefusal(
        resolution.kind === "ambiguous" ? "CCC_PLANNING_REQUEST_QUOTE_AMBIGUOUS" : "CCC_PLANNING_REQUEST_QUOTE_UNRESOLVED",
        "acceptance quote must occur exactly once in one sealed original request or operator answer");
    }
    values = await listCccPlanningStageArtifacts(ctx);
    let review = latestCccPlanningArtifact(values, "acceptance_review", "acceptance-reviewer", "intent");
    if (review && review.record.envelope.status !== "complete") throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_INPUT_UNPUBLISHED", "acceptance review is incomplete");
    let verdict: CccReviewVerdict | null = review ? parseCccPlanningArtifactJson<CccReviewVerdict>(review) : null;
    const inputs = [request, ...answers, cases].map(cccPlanningArtifactRef);
    if (!review) {
      const result = await runCccPlanningStageRole(ctx, deps, { roleId: "acceptance-reviewer", inputs });
      review = requireCccPlanningArtifact(result.submitted, "acceptance_review", "acceptance-reviewer", "intent");
      verdict = result.verdict;
    }
    if (!verdict || !["accept", "reject"].includes(verdict.verdict)) throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_ENVELOPE_INVALID", "acceptance critic did not publish a verdict");
    assertCccPlanningArtifactInputs(review, inputs);
    const objections = await publishCccPlanningVerdictObjections(ctx, verdict, "acceptance-reviewer", cases, [...inputs, cccPlanningArtifactRef(review)]);
    if (verdict.verdict === "reject" || verdict.findings.some((f) => f.severity === "blocking")) return { kind: "rejected", code: "CCC_PLANNING_REVIEW_REJECTED" };
    return { kind: "committed", artifactKeys: [cases.record.key, review.record.key, ...objections.map((r) => r.artifactKey)] };
  };
}
