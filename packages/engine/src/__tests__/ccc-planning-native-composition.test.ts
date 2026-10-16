import { describe, expect, it, vi } from "vitest";
import { CCC_PLANNING_IR_STAGES, type AsyncDataLayer, type TaskStore } from "@fusion/core";
import { createNativeCccPlanningComposition } from "../ccc-planning/native-composition.js";
describe("native planning composition", () => {
  it("constructs all native stages and review/recovery ports without reading settings or touching a target", async () => {
    const getSettings = vi.fn(async () => { throw new Error("startup must not read settings"); });
    const layer = new Proxy({}, { get: () => { throw new Error("startup must not read PostgreSQL"); } }) as AsyncDataLayer;
    const composition = await createNativeCccPlanningComposition({ layer, store: {} as TaskStore, getSettings,
      rootDir: "/private/tmp/unopened-target", fusionDir: "/private/tmp/unopened-target/.fusion", runtimeDistRoot: null });
    expect(Object.keys(composition.stages).sort()).toEqual([...CCC_PLANNING_IR_STAGES].sort());
    expect(composition.sessions.open).toBeTypeOf("function");
    expect(composition.reviewPort).toBeTypeOf("function");
    expect(composition.linkedOutcomePorts.reconcileLinkedOutcome).toBeTypeOf("function");
    expect(getSettings).not.toHaveBeenCalled();
  });
});
