import { execFile as exec } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import { canonicalCccPrdJson, CccPrdImportError, cccPlanningRole, cccPlanningDecisionId, type AsyncDataLayer, type CccPlanningArtifactKind,
  type CccPlanningArtifactRef, type CccPlanningRequirementMapV1, type CccPlanningRoleId, type CccPlanningSpecReadyV1,
  type CccPlanningTaskPlanV1, type CccPlanningVerifierBundleV1, type TaskStore } from "@fusion/core";
import { compileCccPlanningReviewedPacket, createNativeCccPlanningCompiler, resolveNativeCccPlanningCompileTools } from "../ccc-planning/native-compilation.js";
import { prepareCccPlanningVerifier } from "../ccc-planning/verifier-prep.js";
import type { CccPlanningStageArtifact } from "../ccc-planning/stages/shared.js";
import type { CccPlanningStageContext } from "../ccc-planning/ports.js";
import * as authoring from "../ccc-prd/authoring.js";
import * as compile from "../ccc-prd/product-import-preflight.js";
import { createCccPlanningImportStage } from "../ccc-planning/stages/import.js";
const execFile = promisify(exec);
const sha = (v: string) => createHash("sha256").update(v).digest("hex");
const roots: string[] = [];
afterEach(async () => { vi.restoreAllMocks(); for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }); });
async function git(root: string, ...args: string[]) { return (await execFile("git", ["-c", "core.fsmonitor=false", ...args], { cwd: root })).stdout.trim(); }
const request = "Print the hello message.";
const map: CccPlanningRequirementMapV1 = { schema: "ccc-planning.requirement-map.v1", requirements: [{ id: "REQ-1", title: "Hello", statement: "Print hello", proofIds: ["hello"], clauses: [{ id: "001", text: request, derivation: { kind: "request", requestQuotes: [request], acceptanceCaseIds: ["AC-1"] } }] }], nonGoals: [] };
const plan: CccPlanningTaskPlanV1 = { schema: "ccc-planning.task-plan.v1", tasks: [{ id: "T1", title: "Hello", description: "Print hello from src/hello.mjs.", requirementIds: ["REQ-1"], dependencyTaskIds: [], proofIds: ["hello"], ownedPaths: ["src/hello.mjs"], allowedWriteRoots: ["src/hello.mjs"], protectedActionIds: [] }], edges: [], protectedActions: [] };
const verifier: CccPlanningVerifierBundleV1 = { schema: "ccc-planning.verifier-bundle.v1", files: [
  { path: "Taskfile.yml", mode: "100644", content: 'version: "3"\ntasks:\n  verify:hello:\n    cmds:\n      - node proof/hello.mjs src/hello.mjs\n' },
  { path: "proof/hello.mjs", mode: "100644", content: 'import test from "node:test"; import assert from "node:assert/strict"; test("hello", async () => { const m = await import("../src/hello.mjs"); assert.equal(m.hello, "Hello", "[REQ-1]"); });\n' },
], proofs: [{ id: "hello", requirementIds: ["REQ-1"], files: ["Taskfile.yml", "proof/hello.mjs"], taskfileTask: "verify:hello" }], controls: [{ id: "wrong", requirementId: "REQ-1", files: [{ path: "src/hello.mjs", content: 'export const hello = "Wrong";' }] }] };
async function fixture(answered = false) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "ccc-planning-native-compile-"))); roots.push(root);
  await git(root, "init", "--initial-branch=main"); await mkdir(join(root, "src")); await writeFile(join(root, "src/hello.mjs"), 'export const hello = "Wrong";\n');
  await git(root, "add", "src/hello.mjs"); await git(root, "-c", "user.name=Compiler fixture", "-c", "user.email=compile@example.invalid", "commit", "-m", "B0");
  const b0 = await git(root, "rev-parse", "HEAD"); const runId = `ccc-plan:${sha(root).slice(0, 24)}`;
  const records = new Map<string, CccPlanningStageArtifact>();
  function artifact(kind: CccPlanningArtifactKind, value: unknown, role?: CccPlanningRoleId, overrides: Record<string, unknown> = {}): CccPlanningArtifactRef {
    const revision = kind === "original_request" || kind === "decision_request" ? 1 : answered ? 2 : 1;
    const stageId = kind === "original_request" ? "admission" : kind === "operator_answer" ? "operator" : kind === "decision_request" ? "intent" : "spec";
    const text = typeof value === "string" ? value : canonicalCccPrdJson(value); const digest = sha(text); const key = `cccplan-r${String(revision).padStart(3, "0")}-${stageId}-${kind.replaceAll("_", "")}-v01`;
    const envelope = { artifactKey: key, runId, runRevision: revision, kind, status: "complete", stageId, outputDigest: digest, inputs: [], producer: role ? { kind: "model", roleId: role, instanceId: `fixture:${role}`, requestedModel: cccPlanningRole(role).modelId, resolvedModel: cccPlanningRole(role).modelId } : { kind: "controller", roleId: "controller", instanceId: "fixture" }, ...overrides };
    records.set(key, { text, record: { key, envelope } } as CccPlanningStageArtifact); return { artifactKey: key, digest };
  }
  const originalRequest = artifact("original_request", request);
  const question = answered ? artifact("decision_request", { schema: "ccc-planning.decision-request.v1", question: "Which format?", options: ["JSON", "text"], context: [] }, "intent-assessor", { inputs: [originalRequest] }) : null;
  const answer = question ? artifact("operator_answer", { schema: "ccc-planning.operator-answer.v1", decisionId: cccPlanningDecisionId({ revision: 1, questionDigest: question.digest }), actor: "operator", answer: "Print JSON." }, undefined,
    { inputs: [question], producer: { kind: "operator", roleId: "operator", instanceId: "operator:1" }, fence: { kind: "operator", runRevision: 2, controlSeq: 1 } }) : null;
  const clarifiedMap = { ...map, requirements: map.requirements.map((requirement) => ({ ...requirement,
    clauses: requirement.clauses.map((clause) => ({ ...clause, derivation: answer && clause.derivation.kind === "request"
      ? { ...clause.derivation, requestQuotes: [...clause.derivation.requestQuotes, "Print JSON."] } : clause.derivation })) })) };
  const reviewed = { originalRequest, acceptanceCases: artifact("acceptance_cases", { schema: "ccc-planning.acceptance-cases.v1", cases: [{ id: "AC-1", statement: request, requestQuotes: answer ? [request, "Print JSON."] : [request] }], exclusions: [] }, "intent-assessor", { inputs: [originalRequest, ...answer ? [answer] : []] }),
    requirementMap: artifact("requirement_map", clarifiedMap, "spec-author"), finalPrd: artifact("final_prd", "# Model PRD\nPrint hello.\n", "spec-author"), technicalAnnex: artifact("technical_annex", "# Model annex\nUse one module.\n", "spec-author"), taskPlan: artifact("task_plan", plan, "execution-planner"),
    routingPlan: artifact("routing_plan", { schema: "ccc-planning.routing-plan.v1", routes: [{ taskId: "T1", providerId: "writer", modelId: "glm/glm-5.3-flash", transport: "pi" }] }, "execution-planner"), verifierBundle: artifact("verifier_bundle", verifier, "verifier-author"), oracleAudit: artifact("verifier_audit", { kind: "pass" }), finalAdjudication: artifact("adjudication", { kind: "pass" }) } satisfies CccPlanningSpecReadyV1["reviewed"];
  const ctx = { run: { runId, revision: answered ? 2 : 1, planningTaskId: "COMPILE", projectId: "fixture", mode: "spec" }, signal: new AbortController().signal,
    artifacts: { readCccPlanningArtifact: async (_task: string, key: string, options?: { expectedDigest?: string }) => { const v = records.get(key); if (v && options?.expectedDigest !== v.record.envelope.outputDigest) throw new Error("digest drift"); return v ?? null; } } } as unknown as CccPlanningStageContext;
  const facts = { targetRepository: { path: root, baseCommit: b0 }, admittedWriteRoots: [{ path: join(root, ".fusion"), purpose: "Campaign artifacts" }, { path: join(root, "src"), purpose: "Implementation" }], bounds: { maxRequests: 3072, maxDurationMs: 86_400_000, maxConcurrency: 1 }, protectedActions: [] };
  const native = createNativeCccPlanningCompiler({ layer: {} as AsyncDataLayer, store: {} as TaskStore, rootDir: root, runtimeDistRoot: resolve("../cli/dist"), admissionFacts: async () => facts });
  return { root, b0, native, ctx, reviewed, records, facts, answer };
}
describe("native planning preparation compilation", () => {
  it("compiles clarified request quotes from sealed answer inputs without rewriting the original request", async () => {
    const f = await fixture(true); const author = vi.spyOn(authoring, "authorCccPrdPacket");
    const result = await f.native.preparationCompile(f.ctx, f.reviewed);
    expect(result.diagnostics).toEqual([]);
    const authored = await author.mock.results[0]!.value;
    expect(authored.kind).toBe("candidate");
    if (authored.kind !== "candidate") throw new Error("expected compiled answer source");
    expect(authored.sidecar.requirements[0]!.spans.some((span) => span.path === `sources/__fusion__/planning/operator-answers/${f.answer!.artifactKey}.md`)).toBe(true);
    expect(f.records.get(f.reviewed.originalRequest.artifactKey)!.text).toBe(request);
    expect(await git(f.root, "status", "--porcelain")).toBe("");
  });

  it("parks only typed native import response uncertainty and propagates unrelated failures", async () => {
    const ctx = { run: { mode: "build" } } as CccPlanningStageContext;
    for (const code of ["CCC_PRD_IMPORT_LOST_RESPONSE", "CCC_PRD_IMPORT_RECONCILE_TIMEOUT", "CCC_PRD_IMPORT_INJECTED_FAILURE"] as const) {
      const stage = createCccPlanningImportStage(async () => { throw new CccPrdImportError(code, "native uncertainty"); });
      await expect(stage(ctx)).resolves.toEqual({ kind: "blocked", state: "blocked_prerequisite", code: "CCC_PLANNING_IMPORT_REPLAY_REFUSED" });
    }
    for (const error of [new Error("programmer bug"), new CccPrdImportError("CCC_PRD_IMPORT_INVALID_BUNDLE", "invalid bundle"), Object.assign(new Error("forged code"), { code: "CCC_PRD_IMPORT_LOST_RESPONSE" })])
      await expect(createCccPlanningImportStage(async () => { throw error; })(ctx)).rejects.toBe(error);
  });
  it("parks provider pin drift as a provider prerequisite without importing", async () => {
    const f = await fixture(); const stage = createCccPlanningImportStage(async () => { throw Object.assign(new Error("pin digest changed"), { code: "CCC_PROVIDER_PIN_DRIFT" }); });
    await expect(stage({ ...f.ctx, run: { ...f.ctx.run, mode: "build" } })).resolves.toEqual({ kind: "blocked", state: "blocked_provider", code: "CCC_PROVIDER_PIN_DRIFT" });
  });
  it("skips import in Spec mode before opening compiler, target or authority effects", async () => {
    const f = await fixture();
    await expect(f.native.importStage(f.ctx)).resolves.toEqual({ kind: "skipped", reason: "spec-mode" });
    expect(await git(f.root, "status", "--porcelain")).toBe("");
  });
  it("authors and compiles real B1 objects in a disposable clone while preserving the target and model documents", async () => {
    const f = await fixture(); const author = vi.spyOn(authoring, "authorCccPrdPacket"); const compiler = vi.spyOn(compile, "compileCccPrdProductBundle");
    const result = await f.native.preparationCompile(f.ctx, f.reviewed);
    expect(result).toMatchObject({ targetKind: "disposable_clone", diagnostics: [] });
    for (const name of ["packetHash", "sidecarHash", "bundleHash", "toolchainDigest"] as const) expect(result[name]).toMatch(/^[a-f0-9]{64}$/u);
    expect(author).toHaveBeenCalledTimes(1); expect(compiler).toHaveBeenCalledTimes(1);
    const authored = await author.mock.results[0]!.value; const compiled = compiler.mock.results[0]!.value;
    expect(authored.kind).toBe("candidate"); expect(compiled.kind).toBe("bundle");
    expect(result.bundleHash).toBe(compiled.bundleHash); expect(result.packetHash).toBe(compiled.sourceHash); expect(result.sidecarHash).toBe(compiled.sidecarHash);
    expect(compiled.targetRepository.path).not.toBe(f.root); expect(compiled.targetRepository.baseCommit).not.toBe(f.b0);
    expect(await git(f.root, "rev-parse", "HEAD")).toBe(f.b0); expect(await git(f.root, "for-each-ref", "refs/heads/fusion/")).toBe(""); expect(await git(f.root, "status", "--porcelain")).toBe("");
    expect(f.records.get(f.reviewed.finalPrd.artifactKey)!.text).toBe("# Model PRD\nPrint hello.\n");
  });
  it("binds actual target facts before baseline creation while deriving executable custody only from the exact B1 clone", async () => {
    const f = await fixture(); const prepared = await prepareCccPlanningVerifier({ targetRoot: f.root, b0: f.b0, verifierBundle: verifier });
    try {
      const result = await compileCccPlanningReviewedPacket({ ctx: f.ctx, reviewed: f.reviewed, facts: { ...f.facts,
        targetRepository: { path: f.root, baseCommit: prepared.verifierBaseline.predictedCommitOid } },
        scratchRoot: prepared.b0Snapshot.scratchRoot, semanticProofCustodyRepositoryRoot: prepared.b0Snapshot.proofRoot,
        ...await resolveNativeCccPlanningCompileTools(resolve("../cli/dist")) });
      expect(result.bundle.targetRepository).toEqual({ path: f.root, baseCommit: prepared.verifierBaseline.predictedCommitOid });
      expect(await git(f.root, "rev-parse", "HEAD")).toBe(f.b0); expect(await git(f.root, "status", "--porcelain")).toBe("");
      await expect(git(f.root, "cat-file", "-e", `${prepared.verifierBaseline.predictedCommitOid}^{commit}`)).rejects.toThrow();
    } finally { await prepared.dispose(); }
  });
});
