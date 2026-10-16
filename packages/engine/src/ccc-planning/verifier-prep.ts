import { createHash } from "node:crypto";
import { chmod, mkdtemp, mkdir, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { canonicalCccPrdJson, validateCccPlanningVerifierBundleV1, type CccPlanningTaskPlanV1, type CccPlanningVerifierBundleV1 } from "@fusion/core";
import { inspectCccSemanticProofSandboxReadiness, isCccSemanticProofSandboxReady, runCccSemanticProofSandboxedProcess,
  type CccSemanticProofSandboxedProcessResult } from "../ccc-campaign-proof-sandbox.js";
import { cccPlanningProofDefinitionsFromBundle, checkCccPlanningProofCommands } from "./proof-command-policy.js";
import { applyCccPlanningVerifierBaselineRecipe, createCccPlanningVerifierBaselineRecipe, readCccPlanningBaselineTree,
  assertCccPlanningBaselinePaths, runCccPlanningGit, type CccPlanningVerifierBaselineRecipe,
  type CccPlanningVerifierProcessControl } from "./verifier-baseline-recipe.js";

export type CccPlanningB0Snapshot = Readonly<{ proofRoot: string; scratchRoot: string; b0: string;
  taskExecutable?: string; nodeExecutable?: string; deniedReadRoots: readonly string[] }>;

/** FNXC:CccPlanningVerifierPrep 2026-10-16-09:10: Spec preparation copies into an owned disposable repository; never register a worktree/ref or write an object in the admitted target. */
export async function prepareCccPlanningVerifier(i: Readonly<{ targetRoot: string; b0: string;
  verifierBundle: CccPlanningVerifierBundleV1; taskExecutable?: string; nodeExecutable?: string }> & CccPlanningVerifierProcessControl):
  Promise<Readonly<{ verifierBaseline: CccPlanningVerifierBaselineRecipe; b0Snapshot: CccPlanningB0Snapshot; dispose(): Promise<void> }>> {
  i.signal?.throwIfAborted();
  const baseEntries = await readCccPlanningBaselineTree(i.targetRoot, i.b0, i);
  const verifierBaseline = createCccPlanningVerifierBaselineRecipe({ b0: i.b0, baseEntries, verifierBundle: i.verifierBundle });
  const root = await realpath(await mkdtemp(join(tmpdir(), "ccc-planning-verifier-prep-")));
  const proofRoot = join(root, "proof"); const scratchRoot = join(root, "scratch");
  let disposed = false;
  const dispose = async () => { if (!disposed) { disposed = true; await rm(root, { recursive: true, force: true }); } };
  try {
    await mkdir(scratchRoot);
    await runCccPlanningGit(root, ["clone", "--no-hardlinks", "--no-checkout", "--", await realpath(i.targetRoot), proofRoot], undefined, {}, i);
    for (const file of baseEntries) {
      i.signal?.throwIfAborted();
      const path = join(proofRoot, file.path); await mkdir(dirname(path), { recursive: true });
      const content = await runCccPlanningGit(proofRoot, ["cat-file", "blob", file.oid], undefined, {}, i);
      i.signal?.throwIfAborted(); await writeFile(path, content);
      await chmod(path, file.mode === "100755" ? 0o755 : 0o644);
    }
    await applyCccPlanningVerifierBaselineRecipe({ repositoryRoot: proofRoot, verifierBundle: i.verifierBundle, recipe: verifierBaseline,
      signal: i.signal, onSpawn: i.onSpawn });
    for (const file of i.verifierBundle.files) {
      i.signal?.throwIfAborted();
      const path = join(proofRoot, file.path); await mkdir(dirname(path), { recursive: true });
      await writeFile(path, file.content); await chmod(path, file.mode === "100755" ? 0o755 : 0o644);
    }
    const targetRoot = await realpath(i.targetRoot); i.signal?.throwIfAborted();
    return { verifierBaseline, b0Snapshot: { proofRoot, scratchRoot, b0: i.b0, deniedReadRoots: [targetRoot],
      ...(i.taskExecutable ? { taskExecutable: i.taskExecutable } : {}), ...(i.nodeExecutable ? { nodeExecutable: i.nodeExecutable } : {}) }, dispose };
  } catch (error) { await dispose(); throw error; }
}

export type CccPlanningOracleObservation = Readonly<{ phase: "b0" | "control"; proofId: string; requirementId: string | null;
  exitCode: number | null; stdoutSha256: string; stderrSha256: string; tests: number }>;
export type CccPlanningOracleGateResult =
  | Readonly<{ kind: "pass"; oracleSuiteHash: string; observations: readonly CccPlanningOracleObservation[] }>
  | Readonly<{ kind: "blocked"; state: "blocked_prerequisite"; code: "CCC_PLANNING_SANDBOX_UNAVAILABLE" }>
  | Readonly<{ kind: "rejected"; code: "CCC_PLANNING_ORACLE_SETUP_FAILURE" | "CCC_PLANNING_ORACLE_CONTROL_FAILED" |
      "CCC_PLANNING_ORACLE_CONTROL_UNTAGGED"; observations: readonly CccPlanningOracleObservation[] }>;
type OracleInput = Readonly<{ verifierBundle: CccPlanningVerifierBundleV1;
  controls: readonly Readonly<{ requirementId: string; files: readonly Readonly<{ path: string; content: string }>[] }>[];
  b0Snapshot: CccPlanningB0Snapshot;
  sandbox?: Readonly<{ run: typeof runCccSemanticProofSandboxedProcess; readiness: typeof inspectCccSemanticProofSandboxReadiness }> }> & CccPlanningVerifierProcessControl;
const digest = (value: string) => createHash("sha256").update(value).digest("hex");

async function snapshotFiles(root: string, prefix = "", signal?: AbortSignal): Promise<{ path: string; content: Buffer; mode: number }[]> {
  const files: { path: string; content: Buffer; mode: number }[] = [];
  for (const entry of await readdir(join(root, prefix), { withFileTypes: true })) {
    signal?.throwIfAborted();
    if (entry.name === ".git") continue;
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    assertCccPlanningBaselinePaths([{ path }]);
    if (entry.isDirectory()) files.push(...await snapshotFiles(root, path, signal));
    else if (entry.isFile()) files.push({ path, content: await readFile(join(root, path)), mode: 0o644 });
    else throw new Error("proof snapshot contains a symlink or special file");
  }
  assertCccPlanningBaselinePaths(files);
  return files;
}

function safeProofCommands(bundle: CccPlanningVerifierBundleV1): boolean {
  const proofs = cccPlanningProofDefinitionsFromBundle(bundle);
  const candidates = [...new Set(proofs.flatMap((proof) => proof.candidateInputs))];
  const plan: CccPlanningTaskPlanV1 = { schema: "ccc-planning.task-plan.v1", tasks: [{ id: "oracle", title: "oracle",
    description: "oracle", requirementIds: [...new Set(bundle.proofs.flatMap((proof) => proof.requirementIds))],
    dependencyTaskIds: [], proofIds: bundle.proofs.map((proof) => proof.id), ownedPaths: candidates,
    allowedWriteRoots: candidates, protectedActionIds: [] }], edges: [], protectedActions: [] };
  return candidates.length > 0 && checkCccPlanningProofCommands(plan, bundle, proofs).length === 0;
}

function testEvidence(result: CccSemanticProofSandboxedProcessResult): { tests: number; errors: readonly string[]; setup: boolean } {
  // eslint-disable-next-line no-control-regex -- Task decorates a failed command with ANSI colors; those bytes are not test evidence.
  const output = `${result.stdout}\n${result.stderr}`.replace(/\u001b\[[0-9;]*m/gu, "");
  const tests = Number(/^(?:#|ℹ) tests (\d+)\s*$/mu.exec(output)?.[1] ?? 0);
  // The TAP assertion's error field supplies intent. A test name or a console.log tag supplies no evidence.
  const errors = [...output.matchAll(/^\s+error:([^\n]*(?:\n(?!(?:\s+(?:code|name|stack|operator|expected|actual):|\s+\.\.\.))[^\n]*)*)/gmu),
    ...output.matchAll(/^\s+AssertionError \[ERR_ASSERTION\]: ([^\n]+)/gmu)].map((match) => match[1]!);
  return { tests, errors, setup: tests < 1 || result.spawnError !== undefined || result.signal !== null
    || result.exitCode === null || result.timedOut || result.killed || result.outputOverLimit
    || /^(?:#|ℹ) (?:skipped|todo|cancelled) [1-9]\d*\s*$/mu.test(output)
    || /(?:SyntaxError|ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND|ReferenceError|ERR_UNKNOWN_FILE_EXTENSION|Cannot find (?:module|package)|command not found)/u.test(output)
    || (result.exitCode !== 0 && !/code: ['"]?ERR_ASSERTION/u.test(output)) };
}

/** FNXC:CccPlanningOracle 2026-10-16-09:14: G5 runs only the native semantic-proof sandbox; failed setup and printed tags cannot qualify an oracle. Every probe gets a fresh stripped snapshot. */
export async function runCccPlanningOracleGate(i: OracleInput): Promise<CccPlanningOracleGateResult> {
  i.signal?.throwIfAborted();
  const sandbox = i.sandbox ?? { run: runCccSemanticProofSandboxedProcess, readiness: inspectCccSemanticProofSandboxReadiness };
  try {
    if (!isCccSemanticProofSandboxReady(await sandbox.readiness())) return { kind: "blocked", state: "blocked_prerequisite", code: "CCC_PLANNING_SANDBOX_UNAVAILABLE" };
  } catch { i.signal?.throwIfAborted(); return { kind: "blocked", state: "blocked_prerequisite", code: "CCC_PLANNING_SANDBOX_UNAVAILABLE" }; }
  i.signal?.throwIfAborted();
  const observations: CccPlanningOracleObservation[] = [];
  const rejected = (code: "CCC_PLANNING_ORACLE_SETUP_FAILURE" | "CCC_PLANNING_ORACLE_CONTROL_FAILED" | "CCC_PLANNING_ORACLE_CONTROL_UNTAGGED"): CccPlanningOracleGateResult => ({ kind: "rejected", code, observations });
  let files: Awaited<ReturnType<typeof snapshotFiles>>;
  try {
    if (validateCccPlanningVerifierBundleV1(i.verifierBundle).length || !safeProofCommands(i.verifierBundle)
      || !i.b0Snapshot.taskExecutable || canonicalCccPrdJson(i.controls.map(({ requirementId, files }) => ({ requirementId, files }))) !== canonicalCccPrdJson(i.verifierBundle.controls.map(({ requirementId, files }) => ({ requirementId, files }))))
      return rejected("CCC_PLANNING_ORACLE_SETUP_FAILURE");
    const requirements = new Set(i.verifierBundle.proofs.flatMap((proof) => proof.requirementIds));
    if ([...requirements].some((requirementId) => !i.controls.some((control) => control.requirementId === requirementId))) return rejected("CCC_PLANNING_ORACLE_SETUP_FAILURE");
    files = await snapshotFiles(i.b0Snapshot.proofRoot, "", i.signal);
    for (const verifier of i.verifierBundle.files) if (!files.find((file) => file.path === verifier.path)?.content.equals(Buffer.from(verifier.content))) return rejected("CCC_PLANNING_ORACLE_SETUP_FAILURE");
  } catch { i.signal?.throwIfAborted(); return rejected("CCC_PLANNING_ORACLE_SETUP_FAILURE"); }
  const probes = [{ phase: "b0" as const, requirementId: null, files: [] as readonly { path: string; content: string }[] },
    ...i.controls.map((control) => ({ phase: "control" as const, ...control }))];
  for (const probe of probes) {
    const proofs = i.verifierBundle.proofs.filter((proof) => probe.requirementId === null || proof.requirementIds.includes(probe.requirementId));
    for (const proof of proofs) {
      i.signal?.throwIfAborted();
      const root = await realpath(await mkdtemp(join(tmpdir(), "ccc-planning-oracle-attempt-")));
      const proofRoot = join(root, "proof"); const scratchRoot = join(root, "scratch");
      try {
        await mkdir(proofRoot); await mkdir(scratchRoot);
        const material = new Map(files.map((file) => [file.path, file]));
        assertCccPlanningBaselinePaths([...files, ...probe.files]);
        for (const file of probe.files) material.set(file.path, { path: file.path, content: Buffer.from(file.content), mode: 0o644 });
        for (const file of material.values()) { i.signal?.throwIfAborted(); await mkdir(dirname(join(proofRoot, file.path)), { recursive: true }); await writeFile(join(proofRoot, file.path), file.content, { mode: file.mode }); }
        i.signal?.throwIfAborted();
        const result = await sandbox.run({ proofRoot, scratchRoot, taskExecutable: i.b0Snapshot.taskExecutable!,
          nodeExecutable: i.b0Snapshot.nodeExecutable ?? process.execPath, executable: i.b0Snapshot.taskExecutable!,
          args: ["--silent", proof.taskfileTask], deniedReadRoots: [...i.b0Snapshot.deniedReadRoots, i.b0Snapshot.proofRoot],
          timeoutMs: 30_000, maxOutputBytes: 1024 * 1024, signal: i.signal, onSpawn: i.onSpawn });
        i.signal?.throwIfAborted();
        const evidence = testEvidence(result);
        observations.push({ phase: probe.phase, proofId: proof.id, requirementId: probe.requirementId, exitCode: result.exitCode,
          stdoutSha256: result.stdoutSha256, stderrSha256: result.stderrSha256, tests: evidence.tests });
        if (evidence.setup) return rejected(probe.phase === "b0" ? "CCC_PLANNING_ORACLE_SETUP_FAILURE" : "CCC_PLANNING_ORACLE_CONTROL_UNTAGGED");
        if (result.exitCode === 0) return rejected("CCC_PLANNING_ORACLE_CONTROL_FAILED");
        const required = probe.requirementId === null ? proof.requirementIds : [probe.requirementId];
        if (required.some((id) => !evidence.errors.some((error) => error.includes(`[${id}]`)))) return rejected("CCC_PLANNING_ORACLE_CONTROL_UNTAGGED");
      } catch { i.signal?.throwIfAborted(); return rejected(probe.phase === "b0" ? "CCC_PLANNING_ORACLE_SETUP_FAILURE" : "CCC_PLANNING_ORACLE_CONTROL_UNTAGGED"); }
      finally { await rm(root, { recursive: true, force: true }); }
    }
  }
  i.signal?.throwIfAborted();
  return { kind: "pass", oracleSuiteHash: digest(canonicalCccPrdJson(i.verifierBundle)), observations };
}
