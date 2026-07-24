import { describe, expect, it } from "vitest";
import * as injectionAdmission from "../ccc-integration/merge-injection-admission.js";

type InjectionApi = {
  admitMergeInjection(input: unknown): { status: string; code: string; invoked: boolean };
};

const api = injectionAdmission as unknown as InjectionApi;

const localDependencies = {
  merge: { source: "injected-local" as const, implementation: () => undefined },
  review: { source: "injected-local" as const, implementation: () => undefined },
  stash: { source: "injected-local" as const, implementation: () => undefined },
};

describe("CCC Wave 7 speculative merge/review/stash injection policy", () => {
  it.each([
    ["merge", { review: localDependencies.review, stash: localDependencies.stash }, "CF-INJECTION-MISSING-MERGE"],
    ["review", { merge: localDependencies.merge, stash: localDependencies.stash }, "CF-INJECTION-MISSING-REVIEW"],
    ["stash", { merge: localDependencies.merge, review: localDependencies.review }, "CF-INJECTION-MISSING-STASH"],
  ])("CF-017 blocks a missing %s injection", (_name, dependencies, code) => {
    expect(api.admitMergeInjection({ dependencies })).toMatchObject({ status: "blocked", code, invoked: false });
  });

  it("CF-017 blocks a live-provider or config-derived dependency before merger invocation", () => {
    const liveProvider = api.admitMergeInjection({
      dependencies: { ...localDependencies, merge: { source: "live-provider", implementation: () => undefined } },
    });
    const configDiscovery = api.admitMergeInjection({
      dependencies: { ...localDependencies, review: { source: "config-discovery", implementation: () => undefined } },
    });

    expect(liveProvider).toMatchObject({ status: "blocked", code: "CF-INJECTION-LIVE-SOURCE", invoked: false });
    expect(configDiscovery).toMatchObject({ status: "blocked", code: "CF-INJECTION-LIVE-SOURCE", invoked: false });
  });

  it("CF-017 admits only exact injected-local dependencies and never invokes them", () => {
    let calls = 0;
    const implementation = () => { calls += 1; };

    const result = api.admitMergeInjection({
      dependencies: {
        merge: { source: "injected-local", implementation },
        review: { source: "injected-local", implementation },
        stash: { source: "injected-local", implementation },
      },
    });

    expect(result).toEqual({ status: "admitted", code: "CF-INJECTION-ADMITTED", invoked: false });
    expect(calls).toBe(0);
  });
});
