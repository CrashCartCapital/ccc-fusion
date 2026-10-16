import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import * as childProcess from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CccPlanningVerifierBundleV1 } from "@fusion/core";
import { TASK_BIN } from "../../../core/src/__test-utils__/proof-host-tools.js";
import { inspectCccSemanticProofSandboxReadiness, runCccSemanticProofSandboxedProcess } from "../ccc-campaign-proof-sandbox.js";
import { runCccPlanningOracleGate } from "../ccc-planning/verifier-prep.js";
import { runCccPlanningGit } from "../ccc-planning/verifier-baseline-recipe.js";

vi.mock("node:child_process", async (original) => {
  const actual = await original<typeof import("node:child_process")>();
  return { ...actual, spawn: vi.fn(actual.spawn) };
});

const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });
const good = "import test from 'node:test'; import assert from 'node:assert/strict'; test('answer', async () => { const m = await import('../src/answer.mjs').catch(() => ({})); assert.equal(m.answer, 42, '[REQ-answer] expected 42'); });\n";
async function fixture(harness = good, base = "export const answer = 1;", control = "export const answer = 0;") {
  const root = await realpath(await mkdtemp(join(tmpdir(), "ccc-planning-vp-oracle-"))); roots.push(root);
  const proofRoot = join(root, "snapshot"); const scratchRoot = join(root, "scratch");
  await mkdir(join(proofRoot, "src"), { recursive: true }); await mkdir(scratchRoot);
  await writeFile(join(proofRoot, "src/answer.mjs"), base);
  const verifierBundle: CccPlanningVerifierBundleV1 = { schema: "ccc-planning.verifier-bundle.v1", files: [
    { path: "Taskfile.yml", mode: "100644", content: "version: '3'\ntasks:\n  verify:answer:\n    cmds: ['node proof/answer.mjs src/answer.mjs']\n" },
    { path: "proof/answer.mjs", mode: "100644", content: harness },
  ], proofs: [{ id: "answer", requirementIds: ["REQ-answer"], files: ["proof/answer.mjs"], taskfileTask: "verify:answer" }],
  controls: [{ id: "wrong", requirementId: "REQ-answer", files: [{ path: "src/answer.mjs", content: control }] }] };
  for (const file of verifierBundle.files) { await mkdir(dirname(join(proofRoot, file.path)), { recursive: true }); await writeFile(join(proofRoot, file.path), file.content); }
  return { verifierBundle, controls: verifierBundle.controls.map(({ requirementId, files }) => ({ requirementId, files })),
    b0Snapshot: { proofRoot, scratchRoot, b0: "a".repeat(40), taskExecutable: TASK_BIN, nodeExecutable: process.execPath, deniedReadRoots: [] },
    sandbox: { run: runCccSemanticProofSandboxedProcess, readiness: inspectCccSemanticProofSandboxReadiness } };
}
describe("ccc planning G5 oracle gate", () => {
  it("blocks unavailable sandbox readiness before calling a runner", async () => {
    const f = await fixture(); const run = vi.fn(runCccSemanticProofSandboxedProcess);
    const spawn = vi.mocked(childProcess.spawn); spawn.mockClear();
    const outcome = await runCccPlanningOracleGate({ ...f, sandbox: { run, readiness: async () => ({ ready: false, backend: null,
      code: "CCC_SEMANTIC_PROOF_SANDBOX_UNAVAILABLE", message: "unavailable", trustedPaths: [] }) } });
    expect(outcome).toMatchObject({ kind: "blocked", state: "blocked_prerequisite", code: "CCC_PLANNING_SANDBOX_UNAVAILABLE" });
    expect(run).not.toHaveBeenCalled();
    expect(spawn).not.toHaveBeenCalled();
  });
  it("refuses an already aborted oracle before readiness or native spawn", async () => {
    const f = await fixture(); const controller = new AbortController(); const reason = new Error("oracle cancelled");
    controller.abort(reason);
    const run = vi.fn(runCccSemanticProofSandboxedProcess); const readiness = vi.fn(inspectCccSemanticProofSandboxReadiness);
    const spawn = vi.mocked(childProcess.spawn); spawn.mockClear();
    await expect(runCccPlanningOracleGate({ ...f, signal: controller.signal, sandbox: { run, readiness } })).rejects.toBe(reason);
    expect(readiness).not.toHaveBeenCalled(); expect(run).not.toHaveBeenCalled(); expect(spawn).not.toHaveBeenCalled();
  });
  it("refuses a pre-aborted semantic proof before any native spawn", async () => {
    const f = await fixture(); const controller = new AbortController(); const reason = new Error("native proof cancelled");
    controller.abort(reason); const spawn = vi.mocked(childProcess.spawn); spawn.mockClear();
    await expect(runCccSemanticProofSandboxedProcess({ ...f.b0Snapshot, taskExecutable: TASK_BIN,
      nodeExecutable: process.execPath, executable: TASK_BIN, args: ["--silent", "verify:answer"], signal: controller.signal })).rejects.toBe(reason);
    expect(spawn).not.toHaveBeenCalled();
  });
  it("refuses pre-aborted preparation Git before spawning a child", async () => {
    const f=await fixture(); const controller=new AbortController(); const reason=new Error("preparation cancelled");
    controller.abort(reason); const spawn=vi.mocked(childProcess.spawn); spawn.mockClear();
    await expect(runCccPlanningGit(f.b0Snapshot.proofRoot,["--version"],undefined,{}, {signal:controller.signal})).rejects.toBe(reason);
    expect(spawn).not.toHaveBeenCalled();
  });
  it("cancels a native sleeper within two seconds and awaits its exit before returning", async () => {
    const f = await fixture("process.on('SIGTERM', () => {}); console.log('CCC_ORACLE_SLEEPING:' + process.pid); await new Promise(r => setTimeout(r, 2500));\n" + good);
    const controller = new AbortController(); const reason = new Error("native oracle cancelled");
    const spawn = vi.mocked(childProcess.spawn); const original = spawn.getMockImplementation()!;
    const nativeChildren: childProcess.ChildProcess[] = []; let cancelledAt = 0; let sleeperPid = 0;
    spawn.mockImplementation((...args) => {
      const child = original(...args);
      if (args[0] === "/usr/bin/sandbox-exec") {
        nativeChildren.push(child);
        child.stdout?.on("data", (chunk) => {
          if (!controller.signal.aborted && String(chunk).includes("CCC_ORACLE_SLEEPING")) {
            sleeperPid = Number(/CCC_ORACLE_SLEEPING:(\d+)/u.exec(String(chunk))?.[1]);
            cancelledAt = Date.now(); controller.abort(reason);
          }
        });
      }
      return child;
    });
    try {
      const result = await runCccPlanningOracleGate({ ...f, signal: controller.signal }).catch((error: unknown) => error);
      expect(cancelledAt).toBeGreaterThan(0);
      expect(Date.now() - cancelledAt).toBeLessThan(2000);
      expect(result).toBe(reason);
      expect(nativeChildren).toHaveLength(1);
      for (const child of nativeChildren) expect(() => process.kill(child.pid!, 0)).toThrow();
      expect(sleeperPid).toBeGreaterThan(0); expect(() => process.kill(sleeperPid, 0)).toThrow();
    } finally { spawn.mockImplementation(original); }
  });
  it("never starts a control or reports pass after abort during a completed probe", async () => {
    const f = await fixture(); const controller = new AbortController(); const reason = new Error("lease lost after probe");
    const run = vi.fn(async () => {
      controller.abort(reason);
      return { exitCode: 1, signal: null, stdout: "# tests 1\n  error: '[REQ-answer] expected 42'\n  code: ERR_ASSERTION\n",
        stderr: "", stdoutSha256: "a".repeat(64), stderrSha256: "b".repeat(64), timedOut: false, killed: false, outputOverLimit: false };
    });
    await expect(runCccPlanningOracleGate({ ...f, signal: controller.signal, sandbox: { ...f.sandbox, run } })).rejects.toBe(reason);
    expect(run).toHaveBeenCalledTimes(1);
  });
  it("qualifies tagged B0 and defective-control failures through the native sandbox", async () => {
    const result = await runCccPlanningOracleGate(await fixture());
    expect(result).toMatchObject({ kind: "pass", observations: [{ phase: "b0" }, { phase: "control" }] });
    if (result.kind === "pass") expect(result.oracleSuiteHash).toMatch(/^[a-f0-9]{64}$/u);
  });
  it("rejects syntax errors, missing module imports and zero tests as setup failures", async () => {
    for (const content of ["import {", "import './does-not-exist.mjs';\n" + good, "console.log('[REQ-answer] fake tag');\n"]) {
      expect(await runCccPlanningOracleGate(await fixture(content))).toMatchObject({ kind: "rejected", code: "CCC_PLANNING_ORACLE_SETUP_FAILURE" });
    }
  });
  it("rejects a verifier that accepts B0 or a defective control", async () => {
    expect(await runCccPlanningOracleGate(await fixture(good, "export const answer = 42;"))).toMatchObject({ kind: "rejected", code: "CCC_PLANNING_ORACLE_CONTROL_FAILED" });
    expect(await runCccPlanningOracleGate(await fixture(good, undefined, "export const answer = 42;"))).toMatchObject({ kind: "rejected", code: "CCC_PLANNING_ORACLE_CONTROL_FAILED" });
  });
  it("rejects an untagged assertion on B0 and on a defective control", async () => {
    expect(await runCccPlanningOracleGate(await fixture(good.replace("'[REQ-answer] expected 42'", "'expected 42'"))))
      .toMatchObject({ kind: "rejected", code: "CCC_PLANNING_ORACLE_CONTROL_UNTAGGED" });
    const harness = good.replace("assert.equal(m.answer, 42, '[REQ-answer] expected 42');", "if (m.answer === 1) assert.fail('[REQ-answer] baseline'); else assert.fail('untagged control');");
    expect(await runCccPlanningOracleGate(await fixture(harness))).toMatchObject({ kind: "rejected", code: "CCC_PLANNING_ORACLE_CONTROL_UNTAGGED" });
  });
  it("does not count a printed requirement tag as a tagged failed assertion", async () => {
    const harness = "console.log('[REQ-answer]');\n" + good.replace("'[REQ-answer] expected 42'", "'untagged'");
    expect(await runCccPlanningOracleGate(await fixture(harness))).toMatchObject({ kind: "rejected", code: "CCC_PLANNING_ORACLE_CONTROL_UNTAGGED" });
  });
  it("refuses omitted controls and altered on-disk verifier bytes", async () => {
    const f = await fixture();
    expect(await runCccPlanningOracleGate({ ...f, controls: [] })).toMatchObject({ kind: "rejected", code: "CCC_PLANNING_ORACLE_SETUP_FAILURE" });
    await writeFile(join(f.b0Snapshot.proofRoot, "proof/answer.mjs"), "process.exit(0);");
    expect(await runCccPlanningOracleGate(f)).toMatchObject({ kind: "rejected", code: "CCC_PLANNING_ORACLE_SETUP_FAILURE" });
  });
  it("refuses a control replacing a verifier directory as an untagged control failure", async () => {
    const f = await fixture(); const controls = [{ requirementId: "REQ-answer", files: [{ path: "proof", content: "wrong" }] }];
    const verifierBundle = { ...f.verifierBundle, controls: [{ id: "replace-parent", ...controls[0]! }] };
    expect(await runCccPlanningOracleGate({ ...f, verifierBundle, controls }))
      .toMatchObject({ kind: "rejected", code: "CCC_PLANNING_ORACLE_CONTROL_UNTAGGED" });
  });
});
