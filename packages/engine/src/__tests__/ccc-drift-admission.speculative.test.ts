import { describe, expect, it } from "vitest";
import * as proofModule from "../ccc-proof/gate.js";

type ProofApi = { evaluateDeclaredDrift(input: { fields: readonly string[]; baseline: Record<string, unknown>; current: Record<string, unknown> }): { status: "admitted" | "blocked"; code: string } };
const proof = proofModule as unknown as ProofApi;
const fields = ["profile", "sourceHash", "bundleHash", "requirementRegistryHash"] as const;

describe("CCC Wave 6 speculative per-field drift admission", () => {
  it.each(fields)("CF-016 rejects changed declared drift field %s", (field) => {
    expect(proof.evaluateDeclaredDrift({ fields, baseline: { profile: "ccc", sourceHash: "source", bundleHash: "bundle", requirementRegistryHash: "registry" }, current: { profile: "ccc", sourceHash: "source", bundleHash: "bundle", requirementRegistryHash: "registry", [field]: "changed" } })).toMatchObject({ status: "blocked", code: `CF-DRIFT-FIELD-CHANGED:${field}` });
  });

  it.each(fields)("CF-016 rejects absent declared drift field %s", (field) => {
    const baseline = { profile: "ccc", sourceHash: "source", bundleHash: "bundle", requirementRegistryHash: "registry" };
    const current = { ...baseline };
    delete current[field];
    expect(proof.evaluateDeclaredDrift({ fields, baseline, current })).toMatchObject({ status: "blocked", code: `CF-DRIFT-FIELD-ABSENT:${field}` });
  });

  it("CF-016 admits an exact declared drift baseline", () => {
    const current = { profile: "ccc", sourceHash: "source", bundleHash: "bundle", requirementRegistryHash: "registry" };
    expect(proof.evaluateDeclaredDrift({ fields, baseline: current, current })).toMatchObject({ status: "admitted", code: "CF-DRIFT-UNCHANGED" });
  });
});
