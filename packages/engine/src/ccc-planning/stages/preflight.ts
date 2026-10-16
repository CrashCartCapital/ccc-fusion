import type { CccPlanningStageContext, CccPlanningStageFn, CccPlanningStageOutcome, CccPlanningSessionFactory } from "../ports.js";
import { CccPlanningRefusal } from "@fusion/core";
import { createCccPlanningIntentStage } from "./intent.js";
import { createCccPlanningResearchStage } from "./research.js";
import { createCccPlanningDesignStage } from "./design.js";
import { createCccPlanningDesignReviewStage } from "./design-review.js";
import { latestCccPlanningArtifact, listCccPlanningStageArtifacts, parseCccPlanningArtifactJson, readCccPlanningStageArtifact } from "./shared.js";

export type CccPlanningFrontStageDeps = Readonly<{
  promptFor(open: Parameters<CccPlanningSessionFactory["open"]>[0]): Promise<string>;
  runPreflight(ctx: CccPlanningStageContext): Promise<CccPlanningStageOutcome>;
}>;

/* FNXC:CccPlanningPreflight 2026-10-16-09:18: C6 owns actual probe execution; this stage owns durable replay and compares the published receipt with PostgreSQL spend rather than trusting callback counters. */
export function createCccPlanningPreflightStage(deps: Pick<CccPlanningFrontStageDeps, "runPreflight">): CccPlanningStageFn {
  return async (ctx) => {
    const existing = latestCccPlanningArtifact(await listCccPlanningStageArtifacts(ctx), "tool_fidelity_receipt", "controller", "preflight");
    if (existing?.record.envelope.status === "complete") {
      const receipt = parseCccPlanningArtifactJson<{ passed: boolean; preflightSpent: number }>(existing);
      const status = await ctx.ledger.inspectCccPlanningRun(ctx.run.runId);
      if (receipt.preflightSpent !== status.budgets.planning.preflightSpent) throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_ENVELOPE_INVALID", "preflight replay receipt disagrees with native spend");
      return receipt.passed ? { kind: "committed", artifactKeys: [existing.record.key] }
        : { kind: "blocked", state: "blocked_provider", code: "CCC_PROVIDER_PIN_DRIFT" };
    }
    const result = await deps.runPreflight(ctx);
    if (result.kind !== "committed") return result;
    const values = await Promise.all(result.artifactKeys.map(async (key) => {
      const item = (await ctx.artifacts.listCccPlanningArtifacts(ctx.run.planningTaskId)).find((r) => r.key === key);
      if (!item) throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_INPUT_UNPUBLISHED", "preflight callback did not publish its receipt");
      return readCccPlanningStageArtifact(ctx, { artifactKey: key, digest: item.envelope.outputDigest });
    }));
    const receipt = latestCccPlanningArtifact(values, "tool_fidelity_receipt", "controller", "preflight");
    if (!receipt || receipt.record.envelope.status !== "complete") throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_INPUT_UNPUBLISHED", "preflight needs its complete native receipt");
    const content = parseCccPlanningArtifactJson<{ passed: boolean; preflightSpent: number }>(receipt);
    const status = await ctx.ledger.inspectCccPlanningRun(ctx.run.runId);
    if (!content.passed || content.preflightSpent !== status.budgets.planning.preflightSpent) throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_ENVELOPE_INVALID", "preflight receipt disagrees with native spend");
    return result;
  };
}

export function createCccPlanningFrontStages(deps: CccPlanningFrontStageDeps): Readonly<Record<"preflight" | "intent" | "research" | "design" | "design-review", CccPlanningStageFn>> {
  return Object.freeze({ preflight: createCccPlanningPreflightStage(deps), intent: createCccPlanningIntentStage(deps),
    research: createCccPlanningResearchStage(deps), design: createCccPlanningDesignStage(deps), "design-review": createCccPlanningDesignReviewStage(deps) });
}
