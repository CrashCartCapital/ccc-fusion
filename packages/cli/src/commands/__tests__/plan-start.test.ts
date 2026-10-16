import { describe, expect, it, vi } from "vitest";
import { runPlanCommand, type PlanCommandDeps } from "../plan.js";

const HASH = "a".repeat(64);
const INPUT = ["start", "--project", "project-1", "--request-file", "request.md", "--mode", "spec", "--budget-profile", "standard",
  "--authority-receipt", "receipt.json", "--confirm-authority", HASH] as const;

function harness() {
  const stdout: string[] = [];
  const startRun = vi.fn(async () => ({ runId: "ccc-plan:0123456789abcdef01234567", projectId: "project-1", planningTaskId: "FN-1",
    revision: 1, state: "admitted", stateCode: null, mode: "spec", budgetProfile: "standard", policyDigest: HASH,
    deadlineAt: "2026-10-18T00:00:00.000Z", receiptSha256: HASH, allocations: { planning: 1536, implementation: 0, reviewProof: 0 }, plannedPlanningNodes: 14 }));
  const deps = { startRun, osUserName: () => "operator", stdout: (line: string) => stdout.push(line), stderr: () => {},
    readTextFile: vi.fn(), openLayer: vi.fn(), ledger: {}, applyBuildControl: vi.fn() } as unknown as PlanCommandDeps;
  return { deps, startRun, stdout };
}

describe("CL2 plan start", () => {
  it("retains every start flag and the default actor and emits the admitted contract", async () => {
    const h = harness();
    expect(await runPlanCommand([...INPUT, "--json"], h.deps)).toBe(0);
    expect(h.startRun).toHaveBeenCalledWith({ projectId: "project-1", requestFile: "request.md", mode: "spec", budgetProfile: "standard",
      authorityReceipt: "receipt.json", confirmAuthority: HASH, actor: "operator" });
    expect(JSON.parse(h.stdout[0]!)).toMatchObject({ kind: "run_admitted", revision: 1, mode: "spec", budgetProfile: "standard",
      state: "admitted", stateCode: "CCC_PLANNING_STATE_ADMITTED", nativeStateCode: null, policyDigest: HASH, plannedPlanningNodes: 14 });
  });

  it("accepts a trimmed explicit start actor", async () => {
    const h = harness();
    expect(await runPlanCommand([...INPUT, "--actor", "  Ryan  ", "--json"], h.deps)).toBe(0);
    expect(h.startRun.mock.calls[0]?.[0]).toMatchObject({ actor: "Ryan" });
  });

  it("emits PLAN_USAGE before admission for malformed flags", async () => {
    for (const argv of [["start", "--json"], [...INPUT.slice(0, -1), "BAD", "--json"], [...INPUT, "--actor", " ", "--json"]]) {
      const h = harness();
      expect(await runPlanCommand(argv, h.deps)).toBe(2);
      expect(JSON.parse(h.stdout[0]!)).toMatchObject({ ok: false, code: "PLAN_USAGE", error: expect.any(String) });
      expect(h.startRun).not.toHaveBeenCalled();
    }
  });
});
