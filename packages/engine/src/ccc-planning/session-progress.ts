import type { CccPlanningArtifactKind, CccPlanningArtifactStatus } from "@fusion/core";

export type CccPlanningCompletionSet = Readonly<Partial<Record<CccPlanningArtifactKind, number>>>;
export type CccPlanningSessionSummary = Readonly<{
  providerCalls: number;
  artifactCount: number;
  verdictCount: number;
  completed: boolean;
  tools: readonly Readonly<{ name: string; succeeded: number; failed: number }>[];
}>;

/** FNXC:CccPlanningCompletion 2026-10-20-14:20: A published role output ends the native loop; ordinary reads do not. Only fixed names/counts enter audit, never tool arguments, content or arbitrary errors. */
export function createCccPlanningSessionProgress(input: Readonly<{
  toolNames: readonly string[];
  allowedKinds: readonly CccPlanningArtifactKind[];
  completionAlternatives?: readonly CccPlanningCompletionSet[];
  stop(): void;
}>) {
  const issued = new Set(input.toolNames);
  const alternatives = input.completionAlternatives ?? [Object.fromEntries(input.allowedKinds.map((kind) => [kind, 1]))];
  for (const set of alternatives) {
    if (Object.keys(set).length === 0 && input.allowedKinds.length !== 0) throw new Error("empty planning completion set");
    for (const [kind, count] of Object.entries(set)) {
      if (!input.allowedKinds.includes(kind as CccPlanningArtifactKind) || !Number.isSafeInteger(count) || count < 1) throw new Error("invalid planning completion set");
    }
  }
  const artifacts = new Map<CccPlanningArtifactKind, Set<string>>();
  const tools = new Map<string, { succeeded: number; failed: number }>();
  let providerCalls = 0;
  let verdictCount = 0;
  let completed = false;
  const finish = () => { if (!completed) { completed = true; input.stop(); } };
  return {
    get completed() { return completed; },
    reserved() { providerCalls += 1; },
    artifact(kind: CccPlanningArtifactKind, artifactKey: string, status: CccPlanningArtifactStatus) {
      const keys = artifacts.get(kind) ?? new Set<string>();
      keys.add(artifactKey);
      artifacts.set(kind, keys);
      if (status !== "complete" || alternatives.some((set) => Object.entries(set).length > 0
        && Object.entries(set).every(([required, count]) => (artifacts.get(required as CccPlanningArtifactKind)?.size ?? 0) >= count))) finish();
    },
    verdict() { verdictCount += 1; finish(); },
    observe(event: Readonly<{ type: string; toolName?: string; isError?: boolean }>) {
      if (event.type !== "tool_execution_end") return;
      const name = issued.has(event.toolName ?? "") ? event.toolName! : "unissued";
      const counts = tools.get(name) ?? { succeeded: 0, failed: 0 };
      if (event.isError === true) counts.failed += 1; else counts.succeeded += 1;
      tools.set(name, counts);
    },
    summary(): CccPlanningSessionSummary {
      return { providerCalls, artifactCount: [...artifacts.values()].reduce((sum, keys) => sum + keys.size, 0), verdictCount, completed,
        tools: [...tools].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([name, counts]) => ({ name, ...counts })) };
    },
  };
}
