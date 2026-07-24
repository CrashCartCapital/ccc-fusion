import { describe, expect, it } from "vitest";
import * as mutationBoundary from "../ccc-integration/mutation-boundary.js";

type MutationBoundaryApi = {
  canonicalMutationManifest(input: unknown): string;
  admitMutationBoundary(input: unknown): { status: string; code: string; manifestBytes: string };
};

const api = mutationBoundary as unknown as MutationBoundaryApi;

const baseInput = {
  integrationRoot: "/worktrees/wave-7-speculative",
  pwd: "/worktrees/wave-7-speculative",
  checkout: "isolated" as const,
  integrationDirty: false,
  admittedRoots: ["packages/engine/src"],
  observations: [
    { path: "packages/engine/src/ccc-integration/policy.ts", beforeHash: "before-policy", afterHash: "after-policy", kind: "admitted" as const },
    { path: "vault/PRD.md", beforeHash: "vault-stable", afterHash: "vault-stable", kind: "vault-sentinel" as const },
    { path: "../other-project/README.md", beforeHash: "other-stable", afterHash: "other-stable", kind: "unrelated-sentinel" as const },
  ],
};

describe("CCC Wave 7 speculative mutation-boundary policy", () => {
  it("CF-017 canonicalizes equivalent observations independently of insertion order", () => {
    const reversed = { ...baseInput, observations: [...baseInput.observations].reverse() };

    expect(api.canonicalMutationManifest(baseInput)).toBe(api.canonicalMutationManifest(reversed));
  });

  it("CF-017 admits an in-scope change while retaining unchanged sentinels in its manifest", () => {
    const result = api.admitMutationBoundary(baseInput);

    expect(result).toMatchObject({ status: "admitted", code: "CF-MUTATION-ADMITTED" });
    expect(result.manifestBytes).toContain("packages/engine/src/ccc-integration/policy.ts");
    expect(result.manifestBytes).toContain("vault-stable");
  });

  it("CF-017 blocks a changed non-protected vault sentinel with a fixed code", () => {
    const result = api.admitMutationBoundary({
      ...baseInput,
      observations: baseInput.observations.map((observation) => observation.kind === "vault-sentinel"
        ? { ...observation, afterHash: "vault-mutated" }
        : observation),
    });

    expect(result).toMatchObject({ status: "blocked", code: "CF-MUTATION-VAULT-SENTINEL" });
  });

  it("CF-017 blocks a changed unrelated-project sentinel with a fixed code", () => {
    const result = api.admitMutationBoundary({
      ...baseInput,
      observations: baseInput.observations.map((observation) => observation.kind === "unrelated-sentinel"
        ? { ...observation, afterHash: "other-mutated" }
        : observation),
    });

    expect(result).toMatchObject({ status: "blocked", code: "CF-MUTATION-UNRELATED-SENTINEL" });
  });

  it.each([
    ["out-of-scope write", { ...baseInput, observations: [...baseInput.observations, { path: "packages/core/src/forbidden.ts", beforeHash: "a", afterHash: "b", kind: "admitted" as const }] }, "CF-MUTATION-OUT-OF-SCOPE"],
    ["wrong pwd", { ...baseInput, pwd: "/other/pwd" }, "CF-MUTATION-PWD-MISMATCH"],
    ["shared mutable checkout", { ...baseInput, checkout: "shared-mutable" }, "CF-MUTATION-SHARED-CHECKOUT"],
    ["dirty integration checkout", { ...baseInput, integrationDirty: true }, "CF-MUTATION-INTEGRATION-DIRTY"],
  ])("CF-017 blocks %s before mutation authorization", (_caseName, input, code) => {
    expect(api.admitMutationBoundary(input)).toMatchObject({ status: "blocked", code });
  });
});
