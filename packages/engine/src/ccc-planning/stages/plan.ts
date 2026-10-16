import { CccPlanningRefusal, validateCccPlanningTaskPlanV1, validateCccPlanningRoutingPlanV1,
  type CccPlanningTaskPlanV1, type CccPlanningRoutingPlanV1 } from "@fusion/core";
import { diagnoseCccPlanningTaskPlanGraph } from "../graph-gate.js";
import type { CccPlanningStageFn } from "../ports.js";
import { cccPlanningArtifactRef, listCccPlanningStageArtifacts, parseCccPlanningArtifactJson, runCccPlanningStageRole,
  type CccPlanningPromptDeps, type CccPlanningStageArtifact } from "./shared.js";
import { cccPlanningInputsContain, currentCccPlanningArtifact, validateCccPlanningSpecArtifacts } from "./spec.js";

/** FNXC:CccPlanningPlan 2026-10-16-09:25: The planner emits task custody and one pinned route per task. Deterministic graph admission precedes every later review. */
export function validateCccPlanningPlanArtifacts(values: readonly CccPlanningStageArtifact[]): CccPlanningStageArtifact[] {
  const task = currentCccPlanningArtifact(values, "task_plan", "execution-planner");
  const route = currentCccPlanningArtifact(values, "routing_plan", "execution-planner");
  const plan = parseCccPlanningArtifactJson<CccPlanningTaskPlanV1>(task);
  const routing = parseCccPlanningArtifactJson<CccPlanningRoutingPlanV1>(route);
  const problems = [...validateCccPlanningTaskPlanV1(plan), ...validateCccPlanningRoutingPlanV1(routing)];
  if (problems.length) throw new CccPlanningRefusal("CCC_PLANNING_GRAPH_INADMISSIBLE", problems.join("; "));
  const diagnostics = diagnoseCccPlanningTaskPlanGraph(plan);
  if (diagnostics.length) throw new CccPlanningRefusal("CCC_PLANNING_GRAPH_INADMISSIBLE", diagnostics.map((d) => d.message).join("; "));
  if (routing.routes.length !== plan.tasks.length || plan.tasks.some((t) => routing.routes.filter((r) => r.taskId === t.id).length !== 1)
    || routing.routes.some((r) => r.modelId !== "glm/glm-5.3-flash")) throw new CccPlanningRefusal("CCC_PLANNING_ROUTE_NOT_ADMITTED", "each task needs exactly one pinned implementation-writer route");
  return [task, route];
}

export function createCccPlanningPlanStage(deps: CccPlanningPromptDeps): CccPlanningStageFn {
  return async (ctx) => {
    let values = await listCccPlanningStageArtifacts(ctx);
    const spec = validateCccPlanningSpecArtifacts(values);
    const inputs = spec.map(cccPlanningArtifactRef);
    if (!values.some((v) => v.record.envelope.kind === "task_plan" && v.record.envelope.producer.roleId === "execution-planner")) {
      await runCccPlanningStageRole(ctx, deps, { roleId: "execution-planner", inputs });
      values = await listCccPlanningStageArtifacts(ctx);
    }
    const outputs = validateCccPlanningPlanArtifacts(values);
    if (!outputs.every((v) => cccPlanningInputsContain(v, inputs))) throw new CccPlanningRefusal("CCC_PLANNING_REVIEWED_BYTES_DRIFT", "task plan is not derived from the current specification");
    return { kind: "committed", artifactKeys: outputs.map((v) => v.record.key) };
  };
}
