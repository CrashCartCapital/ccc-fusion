import {
  CccPlanningRefusal, validateCccPlanningRequirementMapV1, type CccPlanningArtifactKind,
  type CccPlanningArtifactRef, type CccPlanningRoleId, type CccPlanningDecisionRecordV1,
  type CccPlanningObjectionV1,
} from "@fusion/core";
import { assessCccPlanningObjectionDispositions } from "../objections.js";
import type { CccPlanningStageContext, CccPlanningStageFn } from "../ports.js";
import {
  cccPlanningArtifactRef, listCccPlanningStageArtifacts, parseCccPlanningArtifactJson,
  requireCccPlanningArtifact, runCccPlanningStageRole, type CccPlanningPromptDeps, type CccPlanningStageArtifact,
} from "./shared.js";

/** FNXC:CccPlanningSpec 2026-10-16-09:25: Repairs supersede author candidates by immutable publication order, never by a stage-name sort. Reads have already verified current run, revision and content digests. */
export function currentCccPlanningArtifact(values: readonly CccPlanningStageArtifact[], kind: CccPlanningArtifactKind,
  roleId?: CccPlanningRoleId | "controller"): CccPlanningStageArtifact {
  const selected = values.filter(({ record: { envelope: e } }) => e.kind === kind && (roleId === undefined || e.producer.roleId === roleId))
    .sort((a, b) => b.record.envelope.publishedAt.localeCompare(a.record.envelope.publishedAt)
      || b.record.envelope.version - a.record.envelope.version || b.record.key.localeCompare(a.record.key))[0];
  if (!selected || selected.record.envelope.status !== "complete") throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_INPUT_UNPUBLISHED", `complete ${kind} is required`);
  return selected;
}

export function cccPlanningInputsContain(value: CccPlanningStageArtifact, inputs: readonly CccPlanningArtifactRef[]): boolean {
  return inputs.every((ref) => value.record.envelope.inputs.some((input) => input.artifactKey === ref.artifactKey && input.digest === ref.digest));
}

export function cccPlanningUnresolvedObjections(values: readonly CccPlanningStageArtifact[]) {
  return assessCccPlanningObjectionDispositions(values.filter((v) => v.record.envelope.kind === "objection").map((v) => ({ artifactKey: v.record.key,
    objection: parseCccPlanningArtifactJson<CccPlanningObjectionV1>(v) })),
  values.filter((v) => v.record.envelope.kind === "decision_record" && v.record.envelope.producer.roleId === "spec-author")
    .map((v) => parseCccPlanningArtifactJson<CccPlanningDecisionRecordV1>(v)));
}

export function validateCccPlanningSpecArtifacts(values: readonly CccPlanningStageArtifact[]): CccPlanningStageArtifact[] {
  const map = currentCccPlanningArtifact(values, "requirement_map", "spec-author");
  const problems = validateCccPlanningRequirementMapV1(parseCccPlanningArtifactJson(map));
  if (problems.length) throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_ENVELOPE_INVALID", problems.join("; "));
  const prd = currentCccPlanningArtifact(values, "final_prd", "spec-author");
  const annex = currentCccPlanningArtifact(values, "technical_annex", "spec-author");
  if (!prd.text.trim() || !annex.text.trim()) throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_ENVELOPE_INVALID", "specification documents must not be empty");
  return [map, prd, annex];
}

export function createCccPlanningSpecStage(deps: CccPlanningPromptDeps): CccPlanningStageFn {
  return async (ctx) => {
    let values = await listCccPlanningStageArtifacts(ctx);
    const base = [requireCccPlanningArtifact(values, "original_request"), requireCccPlanningArtifact(values, "acceptance_cases"),
      requireCccPlanningArtifact(values, "research_evidence"), requireCccPlanningArtifact(values, "source_verification"),
      requireCccPlanningArtifact(values, "design_review", "design-a-reviewer"), requireCccPlanningArtifact(values, "design_review", "design-b-reviewer")];
    for (const role of ["designer-a", "designer-b"] as const) {
      const design = values.find((v) => v.record.envelope.kind === "design_alternative" && v.record.envelope.producer.roleId === role);
      if (!design || !["complete", "infeasible"].includes(design.record.envelope.status)) throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_INPUT_UNPUBLISHED", `${role} is missing`);
      base.push(design);
    }
    const inputs = [...base, ...values.filter((v) => v.record.envelope.kind === "objection" || v.record.envelope.kind === "operator_answer")].map(cccPlanningArtifactRef);
    if (!values.some((v) => v.record.envelope.kind === "requirement_map" && v.record.envelope.producer.roleId === "spec-author")) {
      await runCccPlanningStageRole(ctx, deps, { roleId: "spec-author", inputs });
      values = await listCccPlanningStageArtifacts(ctx);
    }
    const outputs = validateCccPlanningSpecArtifacts(values);
    if (!outputs.every((v) => cccPlanningInputsContain(v, base.map(cccPlanningArtifactRef)))) throw new CccPlanningRefusal("CCC_PLANNING_REVIEWED_BYTES_DRIFT", "specification is not derived from the current admitted packet");
    const unresolved = cccPlanningUnresolvedObjections(values);
    if (unresolved.length) return { kind: "rejected", code: "CCC_PLANNING_OBJECTION_UNRESOLVED" };
    return { kind: "committed", artifactKeys: outputs.map((v) => v.record.key) };
  };
}

export function withCccPlanningStage(ctx: CccPlanningStageContext, stageId: CccPlanningStageContext["stageId"]): CccPlanningStageContext {
  return { ...ctx, stageId };
}
