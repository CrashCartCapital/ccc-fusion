export type MergeDependencySource = "injected-local" | "live-provider" | "config-discovery";

export type MergeDependency = Readonly<{
  source: MergeDependencySource;
  implementation: (...args: never[]) => unknown;
}>;

export type MergeInjectionInput = Readonly<{
  dependencies: Readonly<{
    merge?: MergeDependency;
    review?: MergeDependency;
    stash?: MergeDependency;
  }>;
}>;

export type MergeInjectionResult = Readonly<{
  status: "admitted" | "blocked";
  code:
    | "CF-INJECTION-ADMITTED"
    | "CF-INJECTION-MALFORMED"
    | "CF-INJECTION-MISSING-MERGE"
    | "CF-INJECTION-MISSING-REVIEW"
    | "CF-INJECTION-MISSING-STASH"
    | "CF-INJECTION-LIVE-SOURCE";
  invoked: false;
}>;

function isDependency(value: unknown): value is MergeDependency {
  if (value === null || typeof value !== "object") return false;
  const dependency = value as Record<string, unknown>;
  return (dependency.source === "injected-local" || dependency.source === "live-provider" || dependency.source === "config-discovery")
    && typeof dependency.implementation === "function";
}

function result(code: MergeInjectionResult["code"]): MergeInjectionResult {
  return { status: code === "CF-INJECTION-ADMITTED" ? "admitted" : "blocked", code, invoked: false };
}

export function admitMergeInjection(input: unknown): MergeInjectionResult {
  if (input === null || typeof input !== "object") return result("CF-INJECTION-MALFORMED");
  const dependencies = (input as { dependencies?: unknown }).dependencies;
  if (dependencies === null || typeof dependencies !== "object") return result("CF-INJECTION-MALFORMED");
  const dependencySet = dependencies as Record<string, unknown>;
  if (dependencySet.merge === undefined) return result("CF-INJECTION-MISSING-MERGE");
  if (dependencySet.review === undefined) return result("CF-INJECTION-MISSING-REVIEW");
  if (dependencySet.stash === undefined) return result("CF-INJECTION-MISSING-STASH");
  if (!isDependency(dependencySet.merge) || !isDependency(dependencySet.review) || !isDependency(dependencySet.stash)) {
    return result("CF-INJECTION-MALFORMED");
  }

  // FNXC:CCCWave7InjectionAdmission 2026-07-24-14:49: Preflight validates provenance and function shape only; invoking an injected dependency here would make admission itself a live merge/review/stash action.
  if (dependencySet.merge.source !== "injected-local"
    || dependencySet.review.source !== "injected-local"
    || dependencySet.stash.source !== "injected-local") {
    return result("CF-INJECTION-LIVE-SOURCE");
  }

  return result("CF-INJECTION-ADMITTED");
}
