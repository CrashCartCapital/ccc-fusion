import { CccPlanningRefusal, CccPrdImportError } from "@fusion/core";
import type { CccPlanningImportBridgeResult } from "../import-bridge.js";
import type { CccPlanningStageContext, CccPlanningStageFn } from "../ports.js";

/** FNXC:CccPlanningImportStage 2026-10-16-10:05: Spec has no import effects. Native parks and refusals preserve their exact code and the host owns the final fenced state transition. */
export function createCccPlanningImportStage(runBridge: (ctx: CccPlanningStageContext) => Promise<CccPlanningImportBridgeResult>): CccPlanningStageFn {
  return async (ctx) => {
    if (ctx.run.mode === "spec") return { kind: "skipped", reason: "spec-mode" };
    try {
      const result = await runBridge({ ...ctx, stageId: "import" });
      if (result.kind === "imported") return { kind: "committed", artifactKeys: [result.receiptKey] };
      if (result.kind === "budget_exhausted") return { kind: "blocked", state: "budget_exhausted", code: result.code };
      if (result.kind === "parked") return { kind: "blocked", state: "blocked_prerequisite", code: result.code };
      return { kind: "rejected", code: result.code };
    } catch (error) {
      // FNXC:CccPlanningImportStage 2026-10-16-10:36: Only the native importer's named response/reconcile uncertainty is restartable; invalid input and programming failures keep their normal terminal path.
      if (error instanceof CccPrdImportError && ["CCC_PRD_IMPORT_LOST_RESPONSE", "CCC_PRD_IMPORT_RECONCILE_TIMEOUT", "CCC_PRD_IMPORT_INJECTED_FAILURE"].includes(error.code))
        return { kind: "blocked", state: "blocked_prerequisite", code: "CCC_PLANNING_IMPORT_REPLAY_REFUSED" };
      if (error instanceof Error && "code" in error && error.code === "CCC_PROVIDER_PIN_DRIFT")
        return { kind: "blocked", state: "blocked_provider", code: "CCC_PROVIDER_PIN_DRIFT" };
      if (!(error instanceof CccPlanningRefusal)) throw error;
      if (["CCC_PLANNING_BUILD_BASELINE_MISMATCH", "CCC_PLANNING_IMPORT_IDENTITY_DRIFT", "CCC_PLANNING_IMPORT_STOPPED", "CCC_PLANNING_IMPORT_REPLAY_REFUSED"].includes(error.code))
        return { kind: "blocked", state: "blocked_prerequisite", code: error.code };
      if (["CCC_PLANNING_GRAPH_INADMISSIBLE", "CCC_PLANNING_REVIEWED_BYTES_DRIFT", "CCC_PLANNING_ARTIFACT_SLOT_CONFLICT", "CCC_PLANNING_ROUTE_NOT_ADMITTED"].includes(error.code))
        return { kind: "rejected", code: error.code };
      throw error;
    }
  };
}
