import { createHash } from "node:crypto";
import {
  CCC_CAMPAIGN_OPERATOR_STOPPED_PREFIX,
  canonicalCccPrdJson,
  closeUnopenedCccCampaignExecutionAuthorizationMembers,
  markCccPrdImportStopped,
  type CccPrdProductStatus,
  type TaskStore,
  type WorkflowWorkItemState,
} from "@fusion/core";
import { CCC_CAMPAIGN_LIVE_EXECUTION_APPROVAL_REQUIRED_REASON } from "./ccc-campaign-product-control.js";

/**
 * Terminal-with-failure states an ordinary stop may close the import for
 * instead of cancelling. The work item already ended on its own (a proof that
 * was proved failed, for instance), so there is nothing left to cancel; the
 * import row is marked terminal so it stops advertising `reconcile-import`
 * forever, and the workflow's own recorded reason is preserved verbatim.
 *
 * `"completed"` is deliberately excluded: that work item ended by succeeding,
 * not failing, and this path exists only to close out a failure.
 */
const OPERATOR_STOP_CLOSE_OUT_STATES: ReadonlySet<string> =
  new Set<WorkflowWorkItemState>(["cancelled", "failed"]);

export const CCC_CAMPAIGN_OPERATOR_PAUSED_REASON =
  "ccc-operator:campaign-paused";
/*
 * Re-exported rather than restated. Product status detects a terminally stopped
 * campaign by this prefix, so a second copy here could drift from the one that
 * decides what an operator is told.
 */
export { CCC_CAMPAIGN_OPERATOR_STOPPED_PREFIX };

export type CccCampaignOperatorControlAction = "pause" | "resume" | "stop";

type OperatorControlStore = TaskStore;

const OPERATOR_CONTROL_ACTOR = Object.freeze({
  actorId: "ccc-campaign-operator-control",
  actorType: "system" as const,
  actorName: "CCC Campaign Operator Control",
});

export type CccCampaignOperatorControlDescriptor = Readonly<{
  action: CccCampaignOperatorControlAction;
  allowed: boolean;
  reason: string;
  consequence: string;
  recovery: string;
  approvalExpiresAt: string | null;
  confirmation: string | null;
}>;

export type ApplyCccCampaignOperatorControlInput = Readonly<{
  action: CccCampaignOperatorControlAction;
  status: CccPrdProductStatus;
  store: OperatorControlStore;
  reason?: string;
}>;

export type CccCampaignOperatorControlResult = Readonly<{
  action: CccCampaignOperatorControlAction;
  workItemId: string;
  /**
   * For an ordinary stop or pause/resume this reflects the write this control
   * just made. For a stop that closed an already-terminal work item
   * (`closedAfterTerminalFailure: true`), the work item was never written, so
   * this reports the terminal state it already held.
   */
  workItemState: Extract<
    WorkflowWorkItemState,
    "held" | "runnable" | "cancelled" | "failed"
  >;
  taskIds: readonly string[];
  unresolvedEffectsPreserved: boolean;
  /**
   * True when `stop` closed the campaign's import instead of cancelling its
   * workflow: the work item had already reached `failed` or `cancelled` on
   * its own, so there was nothing left to cancel. Callers use this to choose
   * a distinct receipt kind -- "closed after terminal failure", not
   * "stopped" -- since no workflow write actually happened.
   */
  closedAfterTerminalFailure: boolean;
}>;

export class CccCampaignOperatorControlError extends Error {
  public constructor(
    public readonly code: string,
    message: string,
    public readonly safeState?: Readonly<{
      workItemId: string;
      workItemState: string;
    }>,
  ) {
    super(message);
    this.name = "CccCampaignOperatorControlError";
  }
}

type ExactControlContext = Readonly<{
  workItem: CccPrdProductStatus["workItems"][number];
  taskIds: readonly string[];
}>;

function exactControlContext(
  status: CccPrdProductStatus,
): ExactControlContext {
  if (
    status.schema !== "ccc-prd.product-status.v1"
    || status.import.state !== "active"
    || status.import.runnable !== true
  ) {
    throw new CccCampaignOperatorControlError(
      "CCC_CAMPAIGN_OPERATOR_CONTROL_IMPORT_REFUSED",
      "Campaign controls require one active runnable product import.",
    );
  }
  if (status.workItems.length !== 1) {
    throw new CccCampaignOperatorControlError(
      "CCC_CAMPAIGN_OPERATOR_CONTROL_WORK_ITEM_AMBIGUOUS",
      `Campaign controls require exactly one imported workflow work item; found ${status.workItems.length}.`,
    );
  }
  const workItem = status.workItems[0]!;
  const expectedRunId = `ccc-prd:${status.import.importId}`;
  if (
    workItem.kind !== "task"
    || workItem.runId !== expectedRunId
    || workItem.stableWorkflowRunId !== expectedRunId
    || !Number.isSafeInteger(workItem.attempt)
    || workItem.attempt < 0
  ) {
    throw new CccCampaignOperatorControlError(
      "CCC_CAMPAIGN_OPERATOR_CONTROL_CUSTODY_REFUSED",
      `Workflow work item ${workItem.id} does not match exact imported campaign custody.`,
    );
  }
  if (
    status.tasks.length === 0
    || status.tasks.some((task) =>
      !task.present
      || task.nativeTaskId.length === 0
      || task.semanticTaskId.length === 0)
  ) {
    throw new CccCampaignOperatorControlError(
      "CCC_CAMPAIGN_OPERATOR_CONTROL_TASK_CUSTODY_REFUSED",
      "Campaign controls require every imported native task and semantic route to be present.",
    );
  }
  const taskIds = status.tasks
    .map(({ nativeTaskId }) => nativeTaskId)
    .sort();
  if (new Set(taskIds).size !== taskIds.length) {
    throw new CccCampaignOperatorControlError(
      "CCC_CAMPAIGN_OPERATOR_CONTROL_TASK_CUSTODY_REFUSED",
      "Campaign controls refuse duplicate imported native task identities.",
    );
  }
  return { workItem, taskIds };
}

function approvalExpiry(status: CccPrdProductStatus): string | null {
  const expiries = status.approvals
    .filter((approval) =>
      approval.status === "issued" || approval.status === "claimed")
    .map((approval) => approval.campaign.expiresAt)
    .sort();
  return expiries[0] ?? null;
}

function controlDisposition(
  status: CccPrdProductStatus,
  action: CccCampaignOperatorControlAction,
): Readonly<{ allowed: boolean; reason: string }> {
  let context: ExactControlContext;
  try {
    context = exactControlContext(status);
  } catch (error) {
    return {
      allowed: false,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
  const { workItem } = context;
  if (
    workItem.leaseOwner !== null
    || workItem.leaseExpiresAt !== null
    || workItem.state === "running"
  ) {
    return {
      allowed: false,
      reason:
        `Workflow work item ${workItem.id} still has runtime lease custody; wait for the next unleased safe boundary.`,
    };
  }
  if (action === "pause") {
    // FNXC:CccPlanningControl 2026-10-16-10:20: An unleased live-approval hold can be paused. Resume only requeues the existing workflow; its separate native authorization gate still owns execution permission.
    const approvalPark = workItem.state === "manual-required"
      && workItem.blockedReason === CCC_CAMPAIGN_LIVE_EXECUTION_APPROVAL_REQUIRED_REASON
      && (workItem.lastError === CCC_CAMPAIGN_LIVE_EXECUTION_APPROVAL_REQUIRED_REASON
        || workItem.lastError?.startsWith(`${CCC_CAMPAIGN_LIVE_EXECUTION_APPROVAL_REQUIRED_REASON}: ccc-planning:`) === true);
    return workItem.state === "runnable" || workItem.state === "retrying" || approvalPark
      ? {
          allowed: true,
          reason: "Campaign is unleased and can be parked at this safe boundary.",
        }
      : {
          allowed: false,
          reason: `Campaign cannot pause from workflow state ${workItem.state}.`,
        };
  }
  if (action === "resume") {
    return workItem.state === "held"
      && workItem.blockedReason === CCC_CAMPAIGN_OPERATOR_PAUSED_REASON
      ? {
          allowed: true,
          reason: "Campaign is held by the exact operator pause receipt.",
        }
      : {
          allowed: false,
          reason:
            `Campaign cannot resume from workflow state ${workItem.state} without the exact operator pause receipt.`,
        };
  }
  if (
    workItem.state === "runnable"
    || workItem.state === "retrying"
    || workItem.state === "held"
    || workItem.state === "manual-required"
  ) {
    return {
      allowed: true,
      reason:
        "Campaign is unleased and can be terminally stopped without deleting worktrees or receipts.",
    };
  }
  if (OPERATOR_STOP_CLOSE_OUT_STATES.has(workItem.state)) {
    return {
      allowed: true,
      reason:
        `Workflow work item ${workItem.id} already ended as ${workItem.state}; stop closes the campaign's import instead of cancelling an already-terminal workflow.`,
    };
  }
  return {
    allowed: false,
    reason: `Campaign cannot stop from terminal workflow state ${workItem.state}.`,
  };
}

function confirmationIdentity(
  status: CccPrdProductStatus,
  action: CccCampaignOperatorControlAction,
): Record<string, unknown> {
  const { workItem, taskIds } = exactControlContext(status);
  return {
    schema: "ccc-campaign.operator-control-confirmation.v1",
    action,
    projectId: status.projectId,
    import: {
      importId: status.import.importId,
      idempotencyKey: status.import.idempotencyKey,
      packetHash: status.import.packetHash,
      sidecarHash: status.import.sidecarHash,
      bundleHash: status.import.bundleHash,
      targetRepository: status.import.targetRepository,
      targetBase: status.import.targetBase,
      state: status.import.state,
      runnable: status.import.runnable,
    },
    workItem: {
      id: workItem.id,
      runId: workItem.runId,
      stableWorkflowRunId: workItem.stableWorkflowRunId,
      taskId: workItem.taskId,
      state: workItem.state,
      attempt: workItem.attempt,
      leaseOwner: workItem.leaseOwner,
      leaseExpiresAt: workItem.leaseExpiresAt,
      lastError: workItem.lastError,
      blockedReason: workItem.blockedReason,
    },
    taskIds,
    proofAttempts: status.proofs
      .flatMap(({ attempts }) => attempts)
      .map(({ attemptKey, state }) => ({ attemptKey, state }))
      .sort((left, right) => left.attemptKey.localeCompare(right.attemptKey)),
    providerAttempts: status.providerAttempts
      .map(({ attemptKey, state }) => ({ attemptKey, state }))
      .sort((left, right) => left.attemptKey.localeCompare(right.attemptKey)),
    approvals: status.approvals
      .map(({ id, status: approvalStatus, actionId, taskId, campaign }) => ({
        id,
        status: approvalStatus,
        actionId,
        taskId,
        expiresAt: campaign.expiresAt,
      }))
      .sort((left, right) => left.id.localeCompare(right.id)),
  };
}

export function computeCccCampaignOperatorControlConfirmation(
  status: CccPrdProductStatus,
  action: CccCampaignOperatorControlAction,
): string {
  return createHash("sha256")
    .update(canonicalCccPrdJson(confirmationIdentity(status, action)), "utf8")
    .digest("hex");
}

export function describeCccCampaignOperatorControls(
  status: CccPrdProductStatus,
): readonly CccCampaignOperatorControlDescriptor[] {
  const expiresAt = approvalExpiry(status);
  return (["pause", "resume", "stop"] as const).map((action) => {
    const disposition = controlDisposition(status, action);
    const shared = {
      action,
      allowed: disposition.allowed,
      reason: disposition.reason,
      approvalExpiresAt: expiresAt,
      confirmation: disposition.allowed
        ? computeCccCampaignOperatorControlConfirmation(status, action)
        : null,
    };
    if (action === "pause") {
      return {
        ...shared,
        consequence:
          "Parks the unleased workflow at its current safe boundary and pauses every imported task.",
        recovery:
          "Use resume with a fresh status confirmation. Worktrees, proof receipts, approvals, and Git state are preserved.",
      };
    }
    if (action === "resume") {
      return {
        ...shared,
        consequence:
          "Unpauses imported tasks, then makes the operator-held workflow runnable.",
        recovery:
          "Pause again at the next unleased safe boundary. Existing receipts and attempts are reused.",
      };
    }
    return {
      ...shared,
      consequence:
        "Terminally cancels this campaign workflow. It does not delete worktrees, consume merge approval, or claim uncertain effects were settled.",
      recovery:
        "There is no resume after stop. Start a new reviewed import; inspect preserved worktrees and receipts before cleanup.",
    };
  });
}

function assertAllowed(
  status: CccPrdProductStatus,
  action: CccCampaignOperatorControlAction,
): ExactControlContext {
  const context = exactControlContext(status);
  const disposition = controlDisposition(status, action);
  if (!disposition.allowed) {
    const leased =
      context.workItem.leaseOwner !== null
      || context.workItem.leaseExpiresAt !== null
      || context.workItem.state === "running";
    throw new CccCampaignOperatorControlError(
      leased
        ? "CCC_CAMPAIGN_OPERATOR_CONTROL_LEASED"
        : "CCC_CAMPAIGN_OPERATOR_CONTROL_STATE_REFUSED",
      disposition.reason,
    );
  }
  return context;
}

function stopReason(reason: string | undefined): string {
  const canonical = reason?.trim();
  if (
    !canonical
    || canonical !== reason
    || canonical.length < 10
    || canonical.length > 1_000
  ) {
    throw new CccCampaignOperatorControlError(
      "CCC_CAMPAIGN_OPERATOR_STOP_REASON_REQUIRED",
      "Stopping a campaign requires a 10-1000 character canonical operator reason.",
    );
  }
  return canonical;
}

function unresolvedEffects(status: CccPrdProductStatus): boolean {
  return status.proofs.some(({ attempts }) =>
    attempts.some(({ state }) => state === "dispatched_unknown"))
    || status.providerAttempts.some(
      ({ state }) => state === "dispatched_unknown",
    )
    || status.workItems.some(({ state, lastError }) =>
      state === "manual-required"
      && lastError !== null
      && !lastError.includes("APPROVAL_REQUIRED"));
}

async function pauseTasks(
  store: OperatorControlStore,
  taskIds: readonly string[],
  pausedReason: string,
): Promise<void> {
  for (const taskId of taskIds) {
    await store.pauseTask(taskId, true, undefined, {
      pausedByAgentId: "ccc-fusion-local-operator",
      pausedReason,
    });
  }
}

export async function applyCccCampaignOperatorControl(
  input: ApplyCccCampaignOperatorControlInput,
): Promise<CccCampaignOperatorControlResult> {
  const { workItem, taskIds } = assertAllowed(input.status, input.action);
  const commonPatch = {
    expectedState: workItem.state as WorkflowWorkItemState,
    expectedAttempt: workItem.attempt,
    expectedLeaseOwner: null,
    attempt: workItem.attempt,
    retryAfter: null,
    leaseOwner: null,
    leaseExpiresAt: null,
  };
  if (input.action === "pause") {
    await input.store.transitionWorkflowWorkItem(workItem.id, "held", {
      ...commonPatch,
      lastError: workItem.lastError,
      blockedReason: CCC_CAMPAIGN_OPERATOR_PAUSED_REASON,
    });
    try {
      await pauseTasks(
        input.store,
        taskIds,
        CCC_CAMPAIGN_OPERATOR_PAUSED_REASON,
      );
    } catch (error) {
      throw new CccCampaignOperatorControlError(
        "CCC_CAMPAIGN_OPERATOR_CONTROL_TASK_PAUSE_INCOMPLETE",
        `Campaign workflow is safely held, but one or more task pause projections failed: ${error instanceof Error ? error.message : String(error)}`,
        { workItemId: workItem.id, workItemState: "held" },
      );
    }
    return {
      action: input.action,
      workItemId: workItem.id,
      workItemState: "held",
      taskIds,
      unresolvedEffectsPreserved: unresolvedEffects(input.status),
      closedAfterTerminalFailure: false,
    };
  }
  if (input.action === "resume") {
    const unpaused: string[] = [];
    try {
      for (const taskId of taskIds) {
        await input.store.pauseTask(taskId, false);
        unpaused.push(taskId);
      }
      await input.store.transitionWorkflowWorkItem(workItem.id, "runnable", {
        ...commonPatch,
        lastError: null,
        blockedReason: null,
      });
    } catch (error) {
      await Promise.allSettled(unpaused.map((taskId) =>
        input.store.pauseTask(taskId, true, undefined, {
          pausedByAgentId: "ccc-fusion-local-operator",
          pausedReason: CCC_CAMPAIGN_OPERATOR_PAUSED_REASON,
        })));
      throw new CccCampaignOperatorControlError(
        "CCC_CAMPAIGN_OPERATOR_CONTROL_RESUME_INCOMPLETE",
        `Campaign remains safely held because resume did not complete: ${error instanceof Error ? error.message : String(error)}`,
        { workItemId: workItem.id, workItemState: "held" },
      );
    }
    return {
      action: input.action,
      workItemId: workItem.id,
      workItemState: "runnable",
      taskIds,
      unresolvedEffectsPreserved: unresolvedEffects(input.status),
      closedAfterTerminalFailure: false,
    };
  }
  const reason = stopReason(input.reason);
  const reasonDigest = createHash("sha256").update(reason, "utf8").digest("hex");
  const stoppedMarker = `${CCC_CAMPAIGN_OPERATOR_STOPPED_PREFIX}${reasonDigest}`;
  if (OPERATOR_STOP_CLOSE_OUT_STATES.has(workItem.state)) {
    // The workflow already ended terminally on its own; there is nothing to
    // cancel. Close only the import row so it stops advertising
    // reconcile-import forever, and preserve the workflow's own recorded
    // reason verbatim rather than overwriting it.
    const layer = input.store.getAsyncLayer();
    if (!layer) {
      throw new CccCampaignOperatorControlError(
        "CCC_CAMPAIGN_OPERATOR_CONTROL_IMPORT_CLOSE_UNAVAILABLE",
        `PostgreSQL AsyncDataLayer unavailable to close import ${input.status.import.importId} after an already-${workItem.state} workflow.`,
      );
    }
    const preserved = workItem.blockedReason ?? workItem.lastError
      ?? "no recorded reason";
    try {
      await markCccPrdImportStopped({
        layer,
        idempotencyKey: input.status.import.idempotencyKey,
        stoppedReason:
          `${stoppedMarker} ${reason} | terminal-work-item(${workItem.state}): ${preserved}`,
      });
    } catch (error) {
      throw new CccCampaignOperatorControlError(
        "CCC_CAMPAIGN_OPERATOR_CONTROL_IMPORT_CLOSE_FAILED",
        `Campaign import could not be marked terminal after an already-${workItem.state} workflow: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    return {
      action: input.action,
      workItemId: workItem.id,
      workItemState: workItem.state as "cancelled" | "failed",
      taskIds,
      unresolvedEffectsPreserved: true,
      closedAfterTerminalFailure: true,
    };
  }
  await input.store.transitionWorkflowWorkItem(workItem.id, "cancelled", {
    ...commonPatch,
    lastError: stoppedMarker,
    blockedReason: `${stoppedMarker} ${reason}`,
  });
  const executionAuthorization = input.status.executionAuthorization;
  let sealedOpenedEffects = false;
  let authorizationClosureError: unknown = null;
  if (executionAuthorization?.status === "claimed") {
    const layer = input.store.getAsyncLayer();
    if (!layer) {
      authorizationClosureError = new Error(
        `Sealed authorization ${executionAuthorization.authorizationId} requires PostgreSQL custody for unopened-member closure.`,
      );
    } else {
      try {
        const closure =
          await closeUnopenedCccCampaignExecutionAuthorizationMembers(layer, {
            authorityStore: input.store,
            rootDir: input.store.rootDir,
            authorizationId: executionAuthorization.authorizationId,
            actor: OPERATOR_CONTROL_ACTOR,
            runId: workItem.runId,
          });
        sealedOpenedEffects = closure.openedApprovalRequestIds.length > 0;
        const expectedStatus = sealedOpenedEffects ? "claimed" : "settled";
        if (
          closure.authorization.authorizationId
            !== executionAuthorization.authorizationId
          || closure.authorization.status !== expectedStatus
        ) {
          throw new Error(
            `Sealed authorization ${executionAuthorization.authorizationId} returned ${closure.authorization.status}; expected ${expectedStatus} after unopened-member closure.`,
          );
        }
      } catch (error) {
        authorizationClosureError = error;
      }
    }
  }
  let taskPauseError: unknown = null;
  try {
    await pauseTasks(input.store, taskIds, stoppedMarker);
  } catch (error) {
    taskPauseError = error;
  }
  if (authorizationClosureError !== null) {
    const closureReason = authorizationClosureError instanceof Error
      ? authorizationClosureError.message
      : String(authorizationClosureError);
    if (taskPauseError !== null) {
      const pauseReason = taskPauseError instanceof Error
        ? taskPauseError.message
        : String(taskPauseError);
      throw new CccCampaignOperatorControlError(
        "CCC_CAMPAIGN_OPERATOR_CONTROL_STOP_INCOMPLETE",
        `Campaign workflow is terminally stopped, but sealed authorization closure failed (${closureReason}) and one or more task pause projections failed (${pauseReason}).`,
        { workItemId: workItem.id, workItemState: "cancelled" },
      );
    }
    throw new CccCampaignOperatorControlError(
      "CCC_CAMPAIGN_OPERATOR_CONTROL_AUTHORIZATION_CLOSURE_INCOMPLETE",
      `Campaign workflow is terminally stopped and task pause projections completed, but sealed authorization closure failed: ${closureReason}`,
      { workItemId: workItem.id, workItemState: "cancelled" },
    );
  }
  if (taskPauseError !== null) {
    throw new CccCampaignOperatorControlError(
      "CCC_CAMPAIGN_OPERATOR_CONTROL_TASK_STOP_INCOMPLETE",
      `Campaign workflow is terminally stopped, but one or more task pause projections failed: ${taskPauseError instanceof Error ? taskPauseError.message : String(taskPauseError)}`,
      { workItemId: workItem.id, workItemState: "cancelled" },
    );
  }
  return {
    action: input.action,
    workItemId: workItem.id,
    workItemState: "cancelled",
    taskIds,
    closedAfterTerminalFailure: false,
    unresolvedEffectsPreserved:
      sealedOpenedEffects || unresolvedEffects(input.status),
  };
}
