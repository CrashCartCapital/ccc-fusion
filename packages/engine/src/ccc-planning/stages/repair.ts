import { CccPlanningRefusal } from "@fusion/core";
import type { CccPlanningStageFn } from "../ports.js";
import { validateCccPlanningPlanArtifacts } from "./plan.js";
import { createCccPlanningReviewStage, type CccPlanningRepairReceipt } from "./review.js";
import { cccPlanningArtifactRef, listCccPlanningStageArtifacts, parseCccPlanningArtifactJson, runCccPlanningStageRole } from "./shared.js";
import { cccPlanningInputsContain, currentCccPlanningArtifact, validateCccPlanningSpecArtifacts, withCccPlanningStage } from "./spec.js";
import { createCccPlanningVerifierStage, type CccPlanningBackStageDeps } from "./verifier.js";

/** FNXC:CccPlanningRepair 2026-10-16-09:30: The native repair node consumes the review's durable claim and loops internally. Authors inherit attempts; critics receive fresh admitted nodes. No IR edge, detached work, or secondary ledger exists. */
export function createCccPlanningRepairStage(deps: CccPlanningBackStageDeps): CccPlanningStageFn {
  return async (stageCtx) => {
    const ctx = withCccPlanningStage(stageCtx, "repair");
    const keys: string[] = [];
    for (let iteration = 0; iteration <= 4; iteration++) {
      let values = await listCccPlanningStageArtifacts(ctx);
      const adjudication = currentCccPlanningArtifact(values, "adjudication", "controller");
      const verdict = parseCccPlanningArtifactJson<{ verdict: string }>(adjudication).verdict;
      if (verdict === "approve") return keys.length ? { kind: "committed", artifactKeys: keys } : { kind: "skipped", reason: "no-repair-claimed" };
      if (verdict !== "repair") return { kind: "rejected", code: "CCC_PLANNING_REVIEW_REJECTED" };
      const receiptArtifact = values.find((v) => v.record.envelope.kind === "budget_receipt"
        && v.record.envelope.contentSchema === "ccc-planning.repair-receipt.v1"
        && parseCccPlanningArtifactJson<CccPlanningRepairReceipt>(v).adjudication.artifactKey === adjudication.record.key);
      if (!receiptArtifact) throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_INPUT_UNPUBLISHED", "review did not durably publish its native repair claim");
      const receipt = parseCccPlanningArtifactJson<CccPlanningRepairReceipt>(receiptArtifact);
      const status = await ctx.ledger.inspectCccPlanningRun(ctx.run.runId);
      if (receipt.claim.chunkOrdinal > status.counters.repairChunksUsed || status.counters.repairEpochState !== "open")
        throw new CccPlanningRefusal("CCC_PLANNING_REPAIR_EPOCH_CLOSED", "repair claim does not match the native epoch");
      const kinds = { "spec-author": ["requirement_map", "final_prd", "technical_annex"],
        "execution-planner": ["task_plan", "routing_plan"], "verifier-author": ["verifier_bundle"] } as const;
      for (const roleId of ["spec-author", "execution-planner", "verifier-author"] as const) {
        const lineage = receipt.claim.lineages.find((l) => l.roleId === roleId && l.kind === "author-repair");
        if (!lineage) continue;
        const receiptRef = cccPlanningArtifactRef(receiptArtifact);
        const completed = kinds[roleId].every((kind) => values.some((v) => v.record.envelope.kind === kind && v.record.envelope.stageId === "repair"
          && v.record.envelope.producer.roleId === roleId && v.record.envelope.status === "complete" && cccPlanningInputsContain(v, [receiptRef])));
        if (!completed) {
          const candidate = ["original_request", "acceptance_cases", "requirement_map", "final_prd", "technical_annex", "task_plan", "routing_plan", "verifier_bundle"] as const;
          const inputs = [receiptRef, ...candidate.map((kind) => cccPlanningArtifactRef(currentCccPlanningArtifact(values, kind))),
            ...values.filter((v) => v.record.envelope.kind === "objection").map(cccPlanningArtifactRef)];
          const result = await runCccPlanningStageRole(ctx, deps, { roleId, inputs, lineageId: lineage.lineageId });
          keys.push(...result.submitted.map((v) => v.record.key));
          values = await listCccPlanningStageArtifacts(ctx);
        }
        if (roleId === "spec-author") validateCccPlanningSpecArtifacts(values);
        if (roleId === "execution-planner") validateCccPlanningPlanArtifacts(values);
      }
      const verification = await createCccPlanningVerifierStage(deps, receipt.claim)(withCccPlanningStage(ctx, "verifier"));
      if (verification.kind !== "committed") return verification;
      keys.push(...verification.artifactKeys);
      const review = await createCccPlanningReviewStage(deps, receipt.claim)(withCccPlanningStage(ctx, "review"));
      if (review.kind !== "committed") return review;
      keys.push(...review.artifactKeys);
    }
    return { kind: "rejected", code: "CCC_PLANNING_REPAIR_EXHAUSTED" };
  };
}
