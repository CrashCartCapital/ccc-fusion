import { afterEach, describe, expect, it, vi } from "vitest";
import { BUILTIN_CODING_WORKFLOW_IR, type TaskDetail } from "@fusion/core";
import { WorkflowGraphExecutor } from "../workflow-graph-executor.js";
import * as processor from "../workflow-work-processor.js";
import { PermanentError } from "../engine-errors.js";

afterEach(() => vi.useRealTimers());

describe("linked writer native custody (card WR)", () => {
  it("passes the actual graph retry ordinal into each writer handler", async () => {
    const ordinals: unknown[] = [];
    const executor = new WorkflowGraphExecutor({ handlers: { prompt: async (node, ctx) => {
      if (node.id === "execute") {
        ordinals.push((ctx as { nodeAttemptOrdinal?: number }).nodeAttemptOrdinal);
        if (ordinals.length === 1) throw new Error("retry writer");
      }
      return { outcome: "success" };
    } } });
    await executor.run({ id: "FN-WR" } as TaskDetail, { experimentalFeatures: { workflowGraphExecutor: true } }, BUILTIN_CODING_WORKFLOW_IR);
    expect(ordinals).toEqual([1, 2]);
  });

  it("pauses only its same-store owned build and waits for runtime settlement before releasing the held lease", async () => {
    const workItem = { id: "WW-WR", taskId: "FN-WR", runId: "ccc-prd:wr", nodeId: "execute", kind: "task", state: "running", attempt: 2,
      leaseOwner: "writer-owner", leaseExpiresAt: "2099-01-01T00:00:00.000Z", updatedAt: "2026-10-16T00:00:00.000Z" };
    let item = workItem;
    let settle!: () => void;
    let ownedSignal: AbortSignal | undefined;
    const store = {
      listDueWorkflowWorkItems: async () => [item], acquireWorkflowWorkItemLease: async () => item,
      transitionWorkflowWorkItem: vi.fn(async (_id: string, state: string, patch: object) => (item = { ...item, ...patch, state } as typeof item)),
      renewWorkflowWorkItemLease: vi.fn(async () => item), getWorkflowWorkItem: async () => item,
      getCccCampaignContextForTask: async () => ({ schema: "ccc-campaign-context/v1", taskId: workItem.taskId, route: { taskId: workItem.taskId, transport: "pi" }, activeActionLeases: {} }),
      getTask: async () => ({ id: workItem.taskId, title: "Writer" }),
    };
    const run = vi.fn(async (_task, _settings, opts) => {
      ownedSignal = opts.signal;
      await new Promise<void>((resolve) => { settle = resolve; });
      return { disposition: "failed", outcome: "failure", visitedNodeIds: ["execute"], context: {} };
    });
    const processing = processor.processDueWorkflowWorkItem(store as never, { run } as never, undefined,
      { leaseOwner: "writer-owner", leaseDurationMs: 1000, campaignRequired: true });
    await vi.waitFor(() => expect(run).toHaveBeenCalledOnce());
    const stop = (processor as unknown as { stopOwnedCccPlanningBuild?: (store: unknown, input: unknown) => Promise<boolean> }).stopOwnedCccPlanningBuild;
    const unrelated = await stop?.({}, { workItemId: workItem.id, request: "pause" });
    expect(unrelated ?? false).toBe(false);
    let acknowledged = false;
    const stopping = (stop?.(store, { workItemId: workItem.id, request: "pause" }) ?? Promise.resolve(false)).then((value) => { acknowledged = value; return value; });
    await Promise.resolve();
    expect(ownedSignal?.aborted).toBe(true);
    expect(acknowledged).toBe(false);
    expect(store.transitionWorkflowWorkItem).not.toHaveBeenCalled();
    settle();
    await expect(stopping).resolves.toBe(true);
    await processing;
    expect(store.transitionWorkflowWorkItem).toHaveBeenCalledWith(workItem.id, "held", expect.objectContaining({
      blockedReason: "ccc-operator:campaign-paused", attempt: 2, leaseOwner: null, leaseExpiresAt: null,
    }));
    expect(item.state).toBe("held");
    await expect(stop!(store, { workItemId: workItem.id, request: "pause" })).resolves.toBe(false);
  });
  it.each(["result", "throw"])("does not turn a writer closure %s during pause into a resumable held attempt", async (mode) => {
    const workItem = { id: "WW-WR-CLOSURE", taskId: "FN-WR-CLOSURE", runId: "ccc-prd:wr", nodeId: "execute", kind: "task", state: "running", attempt: 1,
      leaseOwner: "writer-owner", leaseExpiresAt: "2099-01-01T00:00:00.000Z", updatedAt: "2026-10-16T00:00:00.000Z" };
    let item = workItem;
    let settle!: () => void;
    const store = { listDueWorkflowWorkItems: async () => [item], acquireWorkflowWorkItemLease: async () => item,
      transitionWorkflowWorkItem: vi.fn(async (_id: string, state: string, patch: object) => (item = { ...item, ...patch, state } as typeof item)),
      renewWorkflowWorkItemLease: vi.fn(async () => item), getWorkflowWorkItem: async () => item,
      getCccCampaignContextForTask: async () => ({ schema: "ccc-campaign-context/v1", taskId: workItem.taskId, route: { taskId: workItem.taskId, transport: "pi" }, activeActionLeases: {} }),
      getTask: async () => ({ id: workItem.taskId, title: "Writer" }) };
    const run = vi.fn(async () => { await new Promise<void>((resolve) => { settle = resolve; }); if (mode === "throw") throw new PermanentError("closure unconfirmed", "CCC_PLANNING_WRITER_CLOSURE_UNCONFIRMED"); return { disposition: "manual-required", outcome: "failure",
      visitedNodeIds: ["execute"], context: { "ccc:retry-classification": "ccc-permanent:CCC_PLANNING_WRITER_CLOSURE_UNCONFIRMED" }, reason: "closure unconfirmed" }; });
    const processing = processor.processDueWorkflowWorkItem(store as never, { run } as never, undefined,
      { leaseOwner: "writer-owner", leaseDurationMs: 1000, campaignRequired: true });
    await vi.waitFor(() => expect(run).toHaveBeenCalledOnce());
    const stopping = processor.stopOwnedCccPlanningBuild(store, { workItemId: workItem.id, request: "pause" });
    const refused = expect(stopping).rejects.toThrow("CCC_PLANNING_CONTROL_PENDING");
    settle(); await refused; await processing;
    expect(item.state).toBe("manual-required");
    expect(store.transitionWorkflowWorkItem).toHaveBeenCalledWith(workItem.id, "manual-required", expect.objectContaining({ blockedReason: "ccc-permanent:CCC_PLANNING_WRITER_CLOSURE_UNCONFIRMED" }));
  });
});
