import { CccPlanningRefusal, type CccReviewVerdict } from "@fusion/core";
import type { CccPlanningStageFn } from "../ports.js";
import { cccPlanningRequestContextInputs } from "../request-context.js";
import { assertCccPlanningArtifactInputs, cccPlanningArtifactRef, latestCccPlanningArtifact, listCccPlanningStageArtifacts, parseCccPlanningArtifactJson, publishCccPlanningVerdictObjections, requireCccPlanningArtifact, runCccPlanningStageRole, settleCccPlanningStageBranches, type CccPlanningPromptDeps } from "./shared.js";

/* FNXC:CccPlanningDesignReview 2026-10-16-09:18: Each cross-family critic sees one candidate and no previous verdict. Every finding is published by the controller so spec adjudication cannot lose a blocking objection. */
export function createCccPlanningDesignReviewStage(deps: CccPlanningPromptDeps): CccPlanningStageFn {
  return async (ctx) => {
    const values = await listCccPlanningStageArtifacts(ctx);
    const base = [requireCccPlanningArtifact(values, "original_request"), requireCccPlanningArtifact(values, "acceptance_cases", "intent-assessor"), requireCccPlanningArtifact(values, "research_evidence", "researcher")];
    const requestInputs = await cccPlanningRequestContextInputs(ctx, base[1]!, base.map(cccPlanningArtifactRef));
    const keys = await settleCccPlanningStageBranches((["a", "b"] as const).map(async (letter) => {
      const roleId = `design-${letter}-reviewer` as const;
      const design = latestCccPlanningArtifact(values, "design_alternative", `designer-${letter}`, "design");
      if (!design || !["complete", "infeasible"].includes(design.record.envelope.status)) throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_INPUT_UNPUBLISHED", `design ${letter} is incomplete`);
      const inputs = [...requestInputs, cccPlanningArtifactRef(design)];
      let review = latestCccPlanningArtifact(values, "design_review", roleId, "design-review");
      if (review && review.record.envelope.status !== "complete") throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_INPUT_UNPUBLISHED", "design review is incomplete");
      let verdict = review ? parseCccPlanningArtifactJson<CccReviewVerdict>(review) : null;
      if (!review) {
        const result = await runCccPlanningStageRole(ctx, deps, { roleId, inputs });
        review = requireCccPlanningArtifact(result.submitted, "design_review", roleId, "design-review");
        verdict = result.verdict;
      }
      if (!verdict || !["accept", "reject"].includes(verdict.verdict)) throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_ENVELOPE_INVALID", "design critic did not publish a verdict");
      assertCccPlanningArtifactInputs(review, inputs);
      const objections = await publishCccPlanningVerdictObjections(ctx, verdict, roleId, design, [...inputs, cccPlanningArtifactRef(review)]);
      return [review.record.key, ...objections.map((ref) => ref.artifactKey)];
    }));
    return { kind: "committed", artifactKeys: keys.flat() };
  };
}
