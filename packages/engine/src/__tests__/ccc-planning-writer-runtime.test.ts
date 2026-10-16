import { describe, expect, it, vi } from "vitest";
import { InProcessRuntime } from "../runtimes/in-process-runtime.js";

const wiring = vi.hoisted(() => ({ compose: vi.fn(), pending: vi.fn(), register: vi.fn(), resolveDist: vi.fn() }));
vi.mock("../ccc-planning/native-composition.js", () => ({ createNativeCccPlanningComposition: wiring.compose }));
vi.mock("../ccc-planning/build-control.js", () => ({ applyPendingCccPlanningBuildControls: wiring.pending }));
vi.mock("../ccc-planning/runtime-digest.js", () => ({ registerCccRunningRuntimeAtEngineStart: wiring.register, resolveCccRuntimeDistRoot: wiring.resolveDist }));

function runtime(config: object = {}, central: object = {}) {
  return new InProcessRuntime({ projectId: "wr-runtime", workingDirectory: "/tmp/wr-runtime", isolationMode: "in-process", maxConcurrent: 1, maxWorktrees: 1, ...config } as never, central as never);
}
describe("linked writer production runtime wiring (card WR)", () => {
  it("composes the native host before startup recovery and reconciles linked runs through BF", async () => {
    const layer = { projectId: "wr-runtime", db: { select: () => ({ from: () => ({ where: async () => [] }) }),
      execute: vi.fn(async () => [{ run_id: "ccc-plan:aaaaaaaaaaaaaaaaaaaaaaaa", state: "building", import_id: "import-wr", planning_task_id: "FN-WR" }]) } };
    const store = { getAsyncLayer: () => layer, getFusionDir: () => "/tmp/wr-runtime/.fusion", getSettings: vi.fn(async () => ({})) };
    const events: string[] = [];
    const reconcileLinkedOutcome = vi.fn(async () => { events.push("reconcile"); });
    wiring.compose.mockImplementationOnce(async () => { events.push("compose"); return { stages: {}, sessions: {}, linkedOutcomePorts: { reconcileLinkedOutcome } }; });
    wiring.resolveDist.mockReturnValue(null); wiring.register.mockResolvedValue(undefined);
    const stop = new Error("stop-after-native-planning-recovery");
    const host = runtime({ externalTaskStore: store, engineInstanceId: "wr-engine" }, { get backendMode() { throw stop; } });
    host.on("error", () => undefined);
    await expect(host.start()).rejects.toBe(stop);
    expect(wiring.register).toHaveBeenCalledWith({ distRoot: null });
    expect(wiring.compose).toHaveBeenCalledWith(expect.objectContaining({ layer, store, rootDir: "/tmp/wr-runtime", fusionDir: "/tmp/wr-runtime/.fusion", runtimeDistRoot: null, getSettings: expect.any(Function) }));
    expect(reconcileLinkedOutcome).toHaveBeenCalledWith(layer, "ccc-plan:aaaaaaaaaaaaaaaaaaaaaaaa");
    expect(events).toEqual(["compose", "reconcile"]);
  });
  it("applies remote pending controls on its exact store before selecting more work", async () => {
    const events: string[] = [];
    const store = { getAsyncLayer: () => ({}), listDueWorkflowWorkItems: vi.fn(async () => { events.push("select"); return []; }) };
    wiring.pending.mockImplementationOnce(async (input) => { expect(input.store).toBe(store); events.push("controls"); return []; });
    const host = runtime() as unknown as { taskStore: unknown; status: string; drainWorkflowContinuations(): Promise<void> };
    host.taskStore = store; host.status = "active";
    await host.drainWorkflowContinuations();
    expect(events).toEqual(["controls", "select"]);
    expect(wiring.pending).toHaveBeenCalledWith({ store });
  });
});
