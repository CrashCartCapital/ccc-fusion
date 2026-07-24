import { describe, expect, it } from "vitest";
import * as proofModule from "../ccc-proof/gate.js";

type ProofApi = { evaluateCampaignCeiling(input: { ceiling: unknown; consumed: number }): { status: "admitted" | "blocked"; code: string; remaining?: number } };
const proof = proofModule as unknown as ProofApi;

describe("CCC Wave 6 speculative finite campaign ceilings", () => {
  it.each([
    [undefined, "CF-CEILING-MISSING"],
    [0, "CF-CEILING-INVALID"],
    ["unbounded", "CF-CEILING-UNBOUNDED"],
  ])("CF-016 rejects missing, invalid, and unbounded ceiling %j", (ceiling, code) => {
    expect(proof.evaluateCampaignCeiling({ ceiling, consumed: 0 })).toMatchObject({ status: "blocked", code });
  });

  it("CF-016 admits only the finite remainder then emits a stable exhaustion code", () => {
    expect(proof.evaluateCampaignCeiling({ ceiling: 2, consumed: 1 })).toMatchObject({ status: "admitted", code: "CF-CEILING-AVAILABLE", remaining: 1 });
    expect(proof.evaluateCampaignCeiling({ ceiling: 2, consumed: 2 })).toMatchObject({ status: "blocked", code: "CF-CEILING-EXHAUSTED", remaining: 0 });
  });
});
