import {
  CccPlanningRefusal, drizzleSql as sql, inspectCccPlanningRun, inspectCccPrdProductStatus, recordCccPlanningBuildControl,
  reconcileCccPlanningCampaignOutcome,
  type CccPlanningRunStatusV1, type CccPrdProductStatus, type TaskStore,
} from "@fusion/core";
import { applyCccCampaignOperatorControl, CCC_CAMPAIGN_OPERATOR_PAUSED_REASON } from "../ccc-campaign-operator-control.js";
import { stopOwnedCccPlanningBuild } from "../workflow-work-processor.js";

export type CccPlanningBuildStopOwner = typeof stopOwnedCccPlanningBuild;
export type CccPlanningBuildControlResult = Readonly<{
  controlSeq: number; appliedDirectly: boolean; noop?: true; route: "campaign-bridge";
}>;
type PendingInput = Readonly<{ store: TaskStore; runId: string; stopLinkedBuild?: CccPlanningBuildStopOwner }>;

function layerFor(store: TaskStore) {
  const layer = store.getAsyncLayer();
  if (!layer) throw new CccPlanningRefusal("CCC_PLANNING_POSTGRES_REQUIRED", "linked build controls require PostgreSQL");
  return layer;
}

async function productFor(input: PendingInput, run: CccPlanningRunStatusV1): Promise<CccPrdProductStatus> {
  if (!run.import?.importId) throw new CccPlanningRefusal("CCC_PLANNING_CONTROL_REQUIRES_CAMPAIGN_BRIDGE", "the run has no linked import");
  const product = await inspectCccPrdProductStatus({ layer: layerFor(input.store), rootDir: input.store.rootDir,
    idempotencyKey: run.import.idempotencyKey });
  if (!product || product.projectId !== run.projectId || product.import.importId !== run.import.importId
    || product.workItems.length !== 1 || product.workItems[0]!.runId !== `ccc-prd:${run.import.importId}`) {
    throw new CccPlanningRefusal("CCC_PLANNING_IMPORT_IDENTITY_DRIFT", "linked control requires one exact native workflow item");
  }
  return product;
}

function unleased(item: CccPrdProductStatus["workItems"][number]): boolean {
  return item.state !== "running" && item.leaseOwner === null && item.leaseExpiresAt === null;
}

function terminalControlSettled(run: CccPlanningRunStatusV1, item: CccPrdProductStatus["workItems"][number],
  request: "pause" | "resume" | "cancel" | undefined): boolean {
  return unleased(item) && item.state === "succeeded" && run.pendingControl === null && (request === "pause"
    ? run.state === "paused" : request === "cancel" ? run.state === "cancelled"
      : request === "resume" && ["accepted", "failed"].includes(run.state));
}

/**
 * FNXC:CccPlanningBuildControl 2026-10-16-09:45:
 * The pending anchor fences new reservations before this native applier runs. Only the exact serving TaskStore may
 * abort a leased processor. No owner means a visible pending request; an owner self-report is insufficient until the
 * native workflow row proves lease release and held/cancelled state. Resume reuses the workflow's existing attempt.
 */
export async function applyPendingCccPlanningBuildControl(input: PendingInput): Promise<CccPlanningBuildControlResult> {
  const layer = layerFor(input.store);
  const run = await inspectCccPlanningRun(layer, input.runId);
  const result = { controlSeq: run.controlSeq, route: "campaign-bridge" as const };
  const request = run.pendingControl?.request;
  if (!request) {
    const item = (await productFor(input, run)).workItems[0]!;
    const previous = run.lastControl?.request;
    const appliedDirectly = terminalControlSettled(run, item, previous) || unleased(item) && (previous === "pause"
      ? item.state === "held" && item.blockedReason === CCC_CAMPAIGN_OPERATOR_PAUSED_REASON && run.state === "paused"
      : previous === "cancel" ? item.state === "cancelled" && run.state === "cancelled"
        : previous === "resume" && item.state === "runnable" && ["building", "importing", "awaiting_execution_authority"].includes(run.state));
    return { ...result, appliedDirectly, noop: true };
  }
  const product = await productFor(input, run);
  const item = product.workItems[0]!;
  let owned = false;
  let applicationError: unknown;
  try {
    if (!unleased(item)) {
      if (request === "resume") throw new CccPlanningRefusal("CCC_PLANNING_FENCE_STALE", "a leased workflow cannot resume");
      owned = await (input.stopLinkedBuild ?? stopOwnedCccPlanningBuild)(input.store, { workItemId: item.id, request });
    } else if (item.state === "succeeded") {
      // FNXC:CccPlanningControl 2026-10-16-11:00: Recover a terminal/control race through the same transactional BF
      // mapping used by native completion. Never requeue the succeeded item or manufacture semantic acceptance here.
      await reconcileCccPlanningCampaignOutcome(layer, run.runId);
    } else {
      await applyCccCampaignOperatorControl({ store: input.store, status: product,
        action: request === "cancel" ? "stop" : request,
        ...(request === "cancel" ? { reason: "CCC planning operator cancellation" } : {}) });
    }
  } catch (error) { applicationError = error; }
  const after = await inspectCccPlanningRun(layer, input.runId);
  const current = (await productFor(input, after)).workItems[0]!;
  // A newer operator action wins; this call must never acknowledge the stale request.
  if (after.controlSeq !== run.controlSeq) return { ...result, appliedDirectly: false };
  const settled = unleased(current) && current.id === item.id && current.attempt === item.attempt
    && after.pendingControl === null && (terminalControlSettled(after, current, request) || (request === "pause"
      ? current.state === "held" && current.blockedReason === CCC_CAMPAIGN_OPERATOR_PAUSED_REASON && after.state === "paused"
      : request === "resume" ? current.state === "runnable" && ["building", "importing", "awaiting_execution_authority"].includes(after.state)
        : current.state === "cancelled" && after.state === "cancelled"));
  if (settled) return { ...result, appliedDirectly: true };
  if (applicationError !== undefined) throw applicationError;
  if (owned) throw new CccPlanningRefusal("CCC_PLANNING_WRITER_CLOSURE_UNCONFIRMED", "owned stop did not prove durable workflow closure");
  return { ...result, appliedDirectly: false };
}

export async function applyCccPlanningBuildControl(input: PendingInput & Readonly<{
  request: "pause" | "resume" | "cancel"; actor: string; reason?: string;
}>): Promise<CccPlanningBuildControlResult> {
  const recorded = await recordCccPlanningBuildControl(layerFor(input.store), input);
  const applied = await applyPendingCccPlanningBuildControl(input);
  // FNXC:CccPlanningControl 2026-10-16-11:04: The recorded sequence identifies this exact requested action. A newer
  // control may drain before the applier's first read, but its success must never acknowledge the original request.
  return { route: applied.route, controlSeq: recorded.controlSeq,
    appliedDirectly: applied.controlSeq === recorded.controlSeq && applied.appliedDirectly,
    ...(recorded.noop ? { noop: true as const } : {}) };
}

export async function applyPendingCccPlanningBuildControls(input: Readonly<{
  store: TaskStore; stopLinkedBuild?: CccPlanningBuildStopOwner;
}>): Promise<readonly (CccPlanningBuildControlResult & Readonly<{ runId: string; code?: string }>)[]> {
  const layer = layerFor(input.store);
  const pending = await layer.db.execute(sql`SELECT run_id, control_seq FROM project.ccc_planning_runs
    WHERE project_id = ${layer.projectId || "__legacy_unscoped__"} AND import_id IS NOT NULL AND control_request IS NOT NULL
    ORDER BY run_id`) as unknown as Array<{ run_id: string; control_seq: number }>;
  return Promise.all(pending.map(async (run) => {
    try {
      return { runId: run.run_id, ...await applyPendingCccPlanningBuildControl({ ...input, runId: run.run_id }) };
    } catch (error) {
      return { runId: run.run_id, controlSeq: run.control_seq, appliedDirectly: false, route: "campaign-bridge" as const,
        code: error instanceof CccPlanningRefusal ? error.code : "CCC_PLANNING_INTERNAL_ERROR" };
    }
  }));
}
