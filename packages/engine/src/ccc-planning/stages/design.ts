import type { CccPlanningStageFn } from "../ports.js";
import { cccPlanningRequestContextInputs } from "../request-context.js";
import { assertCccPlanningArtifactInputs, cccPlanningArtifactRef, latestCccPlanningArtifact, listCccPlanningStageArtifacts, requireCccPlanningArtifact, runCccPlanningStageRole, settleCccPlanningStageBranches, type CccPlanningPromptDeps } from "./shared.js";

/* FNXC:CccPlanningDesign 2026-10-16-09:18: Freeze the same pre-design inputs once, then release both independent design sessions concurrently. Neither receives the other candidate, even during replay after a partial publication. */
export function createCccPlanningDesignStage(deps: CccPlanningPromptDeps): CccPlanningStageFn {
  return async (ctx) => {
    const values = await listCccPlanningStageArtifacts(ctx);
    const acceptance = requireCccPlanningArtifact(values, "acceptance_cases", "intent-assessor");
    const inputs = await cccPlanningRequestContextInputs(ctx, acceptance, [requireCccPlanningArtifact(values, "original_request"), acceptance,
      requireCccPlanningArtifact(values, "research_evidence", "researcher"), requireCccPlanningArtifact(values, "source_verification", "source-verifier")].map(cccPlanningArtifactRef));
    const designs = await settleCccPlanningStageBranches((["designer-a", "designer-b"] as const).map(async (roleId) => {
      const existing = latestCccPlanningArtifact(values, "design_alternative", roleId, "design");
      if (existing && ["complete", "infeasible"].includes(existing.record.envelope.status)) { assertCccPlanningArtifactInputs(existing, inputs); return existing; }
      const result = await runCccPlanningStageRole(ctx, deps, { roleId, inputs });
      const candidate = latestCccPlanningArtifact(result.submitted, "design_alternative", roleId, "design");
      if (!candidate || !["complete", "infeasible"].includes(candidate.record.envelope.status)) return requireCccPlanningArtifact([], "design_alternative", roleId);
      return candidate;
    }));
    if (designs.every((a) => a.record.envelope.status === "infeasible")) return { kind: "rejected", code: "CCC_PLANNING_DESIGN_INFEASIBLE" };
    return { kind: "committed", artifactKeys: designs.map((a) => a.record.key) };
  };
}
