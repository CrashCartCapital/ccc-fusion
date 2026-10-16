import { CccPlanningRefusal, type CccPlanningArtifactRef, type CccPlanningRequirementMapV1, type CccPlanningTaskPlanV1, type CccPlanningVerifierBundleV1 } from "@fusion/core";
import { renderCccPlanningAdmissionFacts, renderCccPlanningFinalPrd, renderCccPlanningTechnicalAnnex,
  cccPlanningOperatorAnswerSourcePath, type CccPlanningAdmissionFacts, type CccPlanningPacketSources } from "./packet.js";
import { cccPlanningRequestSources, type CccPlanningOperatorAnswerSource } from "./request-context.js";
import type { CccPlanningStageContext } from "./ports.js";
import { cccPlanningArtifactRef, cccPlanningSha256, parseCccPlanningArtifactJson, publishCccPlanningControllerArtifact,
  readCccPlanningStageArtifact, type CccPlanningStageArtifact } from "./stages/shared.js";

export type CccPlanningSourceProjectionInput = Readonly<{
  originalRequest: Buffer; requirementMap: CccPlanningRequirementMapV1; taskPlan: CccPlanningTaskPlanV1;
  verifierBundle: CccPlanningVerifierBundleV1; facts: CccPlanningAdmissionFacts;
  operatorAnswers?: readonly CccPlanningOperatorAnswerSource[];
}>;
/** FNXC:CccPlanningPacket 2026-10-16-09:35: Models author semantic documents and structured decisions before the task plan and oracle exist. Controller renderings add compiler grammar only after those inputs exist; they never replace or impersonate the model artifacts. */
export function projectCccPlanningSources(input: CccPlanningSourceProjectionInput): CccPlanningPacketSources {
  return { originalRequest: Buffer.from(input.originalRequest), admissionFacts: renderCccPlanningAdmissionFacts(input.facts),
    finalPrd: renderCccPlanningFinalPrd(input), technicalAnnex: renderCccPlanningTechnicalAnnex(input),
    ...input.operatorAnswers?.length ? { operatorAnswers: input.operatorAnswers.map((answer) => ({ ref: { ...answer.ref }, text: answer.text })) } : {} };
}

export type CccPlanningSourceProjectionParents = Readonly<{
  originalRequest: CccPlanningStageArtifact; requirementMap: CccPlanningStageArtifact; taskPlan: CccPlanningStageArtifact;
  verifierBundle: CccPlanningStageArtifact; finalPrd: CccPlanningStageArtifact; technicalAnnex: CccPlanningStageArtifact;
}>;
export async function publishCccPlanningSourceProjection(ctx: CccPlanningStageContext, input: Readonly<{
  facts: CccPlanningAdmissionFacts; parents: CccPlanningSourceProjectionParents;
  operatorAnswers?: readonly CccPlanningOperatorAnswerSource[];
}>): Promise<Readonly<{ sources: CccPlanningPacketSources; projection: CccPlanningArtifactRef }>> {
  const expected = { originalRequest: "original_request", requirementMap: "requirement_map", taskPlan: "task_plan",
    verifierBundle: "verifier_bundle", finalPrd: "final_prd", technicalAnnex: "technical_annex" };
  const refs: CccPlanningArtifactRef[] = [];
  for (const [name, value] of Object.entries(input.parents)) {
    const ref = cccPlanningArtifactRef(value);
    const stored = await readCccPlanningStageArtifact(ctx, ref);
    const e = stored.record.envelope;
    if (e.kind !== expected[name as keyof typeof expected] || e.status !== "complete" || stored.text !== value.text
      || (name !== "originalRequest" && e.producer.kind !== "model"))
      throw new CccPlanningRefusal("CCC_PLANNING_REVIEWED_BYTES_DRIFT", "projection parent differs from the current model artifact");
    refs.push(ref);
  }
  const answers = [];
  for (const answer of input.operatorAnswers ?? []) {
    const stored = await readCccPlanningStageArtifact(ctx, answer.ref);
    const source = cccPlanningRequestSources([stored])[0];
    if (!source || source.kind !== "operator_answer" || source.text !== answer.text)
      throw new CccPlanningRefusal("CCC_PLANNING_REVIEWED_BYTES_DRIFT", "projection answer differs from its validated artifact");
    answers.push(source); refs.push(source.ref);
  }
  const p = input.parents;
  const sources = projectCccPlanningSources({ originalRequest: Buffer.from(p.originalRequest.text), facts: input.facts,
    requirementMap: parseCccPlanningArtifactJson<CccPlanningRequirementMapV1>(p.requirementMap),
    taskPlan: parseCccPlanningArtifactJson<CccPlanningTaskPlanV1>(p.taskPlan),
    verifierBundle: parseCccPlanningArtifactJson<CccPlanningVerifierBundleV1>(p.verifierBundle), operatorAnswers: answers });
  const sourceDigests = Object.fromEntries((["originalRequest", "admissionFacts", "finalPrd", "technicalAnnex"] as const).map((key) => [key, cccPlanningSha256(sources[key])]));
  const content = { schema: "ccc-planning.source-projection.v1", renderer: "ccc-planning.packet.v1", sourceDigests,
    semanticDocuments: [cccPlanningArtifactRef(p.finalPrd), cccPlanningArtifactRef(p.technicalAnnex)], parents: refs,
    ...answers.length ? { operatorAnswerSources: answers.map((answer) => ({ artifact: answer.ref,
      path: cccPlanningOperatorAnswerSourcePath(answer), textSha256: cccPlanningSha256(answer.text) })) } : {} };
  const projection = await publishCccPlanningControllerArtifact({ ...ctx, stageId: "review" }, {
    kind: "source_projection", slot: `p${cccPlanningSha256(JSON.stringify(content)).slice(0, 19)}`,
    contentSchema: content.schema, content: { type: "json", value: content }, inputs: refs });
  return { sources, projection };
}
