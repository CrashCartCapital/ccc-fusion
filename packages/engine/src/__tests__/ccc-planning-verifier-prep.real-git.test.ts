import { execFile as exec } from "node:child_process";
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { computeCccPlanningClosureDigest, type CccPlanningSpecReadyV1, type CccPlanningVerifierBundleV1 } from "@fusion/core";
import { assembleCccPlanningSpecReady } from "../ccc-planning/spec-ready.js";
import { prepareCccPlanningVerifier } from "../ccc-planning/verifier-prep.js";
import { applyCccPlanningVerifierBaselineRecipe } from "../ccc-planning/verifier-baseline-recipe.js";

const execFile = promisify(exec);
const roots: string[] = [];
const bundle: CccPlanningVerifierBundleV1 = {
  schema: "ccc-planning.verifier-bundle.v1",
  files: [
    { path: "Taskfile.yml", mode: "100644", content: "version: '3'\ntasks:\n  verify:answer:\n    cmds: ['node proof/answer.mjs src/answer.mjs']\n" },
    { path: "proof/answer.mjs", mode: "100644", content: "import test from 'node:test'; import assert from 'node:assert/strict'; test('[REQ-answer]', async () => { const m = await import('../src/answer.mjs').catch(() => ({})); assert.equal(m.answer, 42, '[REQ-answer] expected 42'); });\n" },
  ],
  proofs: [{ id: "answer", requirementIds: ["REQ-answer"], files: ["proof/answer.mjs"], taskfileTask: "verify:answer" }],
  controls: [{ id: "wrong", requirementId: "REQ-answer", files: [{ path: "src/answer.mjs", content: "export const answer = 0;\n" }] }],
};
async function git(root: string, ...args: string[]) { return (await execFile("git", ["-c", "core.fsmonitor=false", ...args], { cwd: root })).stdout; }
async function fixture() {
  const root = await realpath(await mkdtemp(join(tmpdir(), "ccc-planning-vp-git-"))); roots.push(root);
  await git(root, "init", "--initial-branch=main");
  await mkdir(join(root, "src")); await writeFile(join(root, "src/answer.mjs"), "export const answer = 1;\n");
  await git(root, "add", "src/answer.mjs");
  await git(root, "-c", "user.name=VP fixture", "-c", "user.email=vp@example.invalid", "commit", "-m", "B0");
  return { root, b0: (await git(root, "rev-parse", "HEAD")).trim() };
}
async function snapshot(root: string) {
  return Promise.all([git(root, "rev-parse", "HEAD"), git(root, "for-each-ref"), git(root, "status", "--porcelain=v2"),
    git(root, "count-objects", "-v"), readFile(join(root, ".git/index")).then((bytes) => bytes.toString("hex"))]);
}
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });

describe("ccc planning verifier preparation", () => {
  it("recreates identical B1 twice in isolated repositories without touching the admitted target", async () => {
    const f = await fixture(); const before = await snapshot(f.root);
    const a = await prepareCccPlanningVerifier({ targetRoot: f.root, b0: f.b0, verifierBundle: bundle });
    const b = await prepareCccPlanningVerifier({ targetRoot: f.root, b0: f.b0, verifierBundle: bundle });
    try {
      expect(a.verifierBaseline.predictedCommitOid).toMatch(/^[a-f0-9]{40}$/u);
      expect(a.verifierBaseline.predictedCommitOid).not.toBe(f.b0);
      expect(b.verifierBaseline).toEqual(a.verifierBaseline);
      expect(await git(a.b0Snapshot.proofRoot, "show", `${a.verifierBaseline.predictedCommitOid}:Taskfile.yml`)).toBe(bundle.files[0]!.content);
      expect(await git(a.b0Snapshot.proofRoot, "show", `${a.verifierBaseline.predictedCommitOid}:proof/answer.mjs`)).toBe(bundle.files[1]!.content);
      expect(await snapshot(f.root)).toEqual(before);
    } finally { await a.dispose(); await b.dispose(); }
  });
  it("changes B1 when a verifier byte changes and refuses a mismatched replay before creating a ref", async () => {
    const f = await fixture(); const a = await prepareCccPlanningVerifier({ targetRoot: f.root, b0: f.b0, verifierBundle: bundle });
    const changed = { ...bundle, files: bundle.files.map((file) => ({ ...file, content: `${file.content}\n` })) };
    const b = await prepareCccPlanningVerifier({ targetRoot: f.root, b0: f.b0, verifierBundle: changed });
    try {
      expect(b.verifierBaseline.predictedCommitOid).not.toBe(a.verifierBaseline.predictedCommitOid);
      await expect(applyCccPlanningVerifierBaselineRecipe({ repositoryRoot: f.root, verifierBundle: changed,
        recipe: a.verifierBaseline })).rejects.toMatchObject({ code: "CCC_PLANNING_BUILD_BASELINE_MISMATCH" });
      expect((await git(f.root, "for-each-ref", "refs/heads/fusion/")).trim()).toBe("");
      expect((await git(f.root, "rev-parse", "HEAD")).trim()).toBe(f.b0);
    } finally { await a.dispose(); await b.dispose(); }
  });
  it("refuses directory spelling collisions within the verifier and against the B0 tree", async () => {
    const f = await fixture();
    for (const files of [
      [...bundle.files, { path: "PROOF/fixture.txt", mode: "100644" as const, content: "fixture" }],
      [...bundle.files, { path: "SRC/extra.txt", mode: "100644" as const, content: "fixture" }],
      [...bundle.files, { path: "proof", mode: "100644" as const, content: "file above harness" }],
    ]) await expect(prepareCccPlanningVerifier({ targetRoot: f.root, b0: f.b0, verifierBundle: { ...bundle, files } }))
      .rejects.toMatchObject({ code: "CCC_PLANNING_BUILD_BASELINE_MISMATCH" });
    expect((await git(f.root, "rev-parse", "HEAD")).trim()).toBe(f.b0);
  });
  it("refuses a B0 tree containing denied environment files before copying its contents", async () => {
    const f = await fixture(); await writeFile(join(f.root, ".envrc"), "synthetic denied-file fixture\n");
    await git(f.root, "add", ".envrc"); await git(f.root, "-c", "user.name=VP fixture", "-c", "user.email=vp@example.invalid", "commit", "-m", "denied fixture");
    const b0 = (await git(f.root, "rev-parse", "HEAD")).trim();
    let result: Awaited<ReturnType<typeof prepareCccPlanningVerifier>> | undefined;
    try { await expect(prepareCccPlanningVerifier({ targetRoot: f.root, b0, verifierBundle: bundle }).then((value) => { result = value; return value; }))
      .rejects.toMatchObject({ code: "CCC_PLANNING_BUILD_BASELINE_MISMATCH" }); }
    finally { await result?.dispose(); }
  });
  it("seals the reviewed closure and changes its digest when any reviewed input changes", async () => {
    const f = await fixture(); const prepared = await prepareCccPlanningVerifier({ targetRoot: f.root, b0: f.b0, verifierBundle: bundle });
    try {
      const keys = ["originalRequest", "acceptanceCases", "requirementMap", "finalPrd", "technicalAnnex", "taskPlan", "routingPlan", "verifierBundle", "oracleAudit", "finalAdjudication"] as const;
      const reviewed = Object.fromEntries(keys.map((key, index) => [key, { artifactKey: `cccplan-r001-review-a${index}-v01`, digest: String(index).repeat(64) }])) as CccPlanningSpecReadyV1["reviewed"];
      const closure = Object.values(reviewed);
      const input = { runId: `ccc-plan:${"a".repeat(24)}`, runRevision: 1, mode: "spec" as const,
        target: { projectId: "vp", repositoryPath: f.root, admittedBase: f.b0 }, closure, reviewed,
        gates: (["G0", "G1", "G2", "G3", "G4", "G5"] as const).map((gate) => ({ gate, verdict: "pass" as const, evidence: closure,
          inputClosureDigest: computeCccPlanningClosureDigest(closure) })), verifierBaseline: prepared.verifierBaseline,
        preparationCompile: { targetKind: "disposable_clone" as const, packetHash: "a".repeat(64), sidecarHash: "b".repeat(64), bundleHash: "c".repeat(64), toolchainDigest: "d".repeat(64), diagnostics: [] as const },
        graphAdmission: { graphDigest: "e".repeat(64), diagnostics: [] as const }, spend: { planningCallsIssued: 1, planningAllocation: 100, implementationReserved: 0 as const, reviewProofReserved: 0 as const } };
      const a = assembleCccPlanningSpecReady(input);
      for (const key of keys) {
        const changed = { ...reviewed[key], digest: "f".repeat(64) };
        const refs = closure.map((ref) => ref.artifactKey === changed.artifactKey ? changed : ref);
        const b = assembleCccPlanningSpecReady({ ...input, reviewed: { ...reviewed, [key]: changed }, closure: refs,
          gates: input.gates.map((gate) => ({ ...gate, evidence: refs, inputClosureDigest: computeCccPlanningClosureDigest(refs) })) });
        expect(b.closureDigest).not.toBe(a.closureDigest);
      }
      expect(a.closureDigest).toBe(computeCccPlanningClosureDigest(closure));
      expect(Object.isFrozen(a)).toBe(true); expect(Object.isFrozen(a.reviewed)).toBe(true);
      expect(() => assembleCccPlanningSpecReady({ ...input, gates: input.gates.filter((gate) => gate.gate !== "G5") })).toThrow(/REVIEWED_BYTES_DRIFT/u);
      expect(() => assembleCccPlanningSpecReady({ ...input, closure: closure.slice(1) })).toThrow(/REVIEWED_BYTES_DRIFT/u);
    } finally { await prepared.dispose(); }
  });
});
