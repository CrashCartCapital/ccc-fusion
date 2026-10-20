import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { realpathSync } from "node:fs";
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CccProviderAttemptLimitError, canonicalCccPrdJson, cccPlanningRole, decodeCccPlanningArtifactKey, type CccPlanningRunCustody } from "@fusion/core";
import { createCccPlanningRepositorySnapshot } from "../ccc-planning/repository-snapshot.js";
import { createCccPlanningPacketDirectory } from "../ccc-planning/packet-dir.js";
import { cccPlanningSessionPromptDigest, createCccPlanningSessionFactory, type CccPlanningSessionFactoryOptions, type CccPlanningRolePublication, type CccPlanningSessionOpen } from "../ccc-planning/session-factory.js";
import type { AgentOptions } from "../pi.js";
import { createAgentSession } from "@earendil-works/pi-coding-agent";
import { CCC_WRITER_SHELL_PROFILE_TEMPLATE_SHA256, readCccConfinementOsBuild } from "../ccc-confinement/confined-shell.js";
import { createCccPlanningResearchTools } from "../ccc-planning/stages/research.js";
import { createCccPlanningSessionProgress } from "../ccc-planning/session-progress.js";
import { createCccProbeEchoTool } from "../ccc-confinement/probe-echo-tool.js";
// Real createFnAgent composition, with only provider/bootstrap I/O replaced. No host credentials or provider requests.
vi.mock("../custom-providers.js", () => ({ readCustomProviders: () => [{ id: "omniroute-pinned", name: "OmniRoute Pinned", apiType: "openai-compatible", baseUrl: "http://127.0.0.1:1/v1", modelSync: "disabled", models: [{ id: "minimax/MiniMax-M3", name: "M3" }] }] }));
vi.mock("@earendil-works/pi-coding-agent", async (original) => ({ ...await original<typeof import("@earendil-works/pi-coding-agent")>(), createAgentSession: vi.fn(), getAgentDir: () => "/tmp/ccc-sf-isolated-agent" }));
vi.mock("../auth-storage.js", () => ({ createFusionAuthStorage: () => ({}), createFusionModelRegistry: async () => ({
    modelRuntime: { getAuth: vi.fn(async () => ({ auth: { headers: {} } })), stream: vi.fn(), streamSimple: vi.fn(), complete: vi.fn(), completeSimple: vi.fn() },
    find: (provider: string, id: string) => ({ provider, id, name: id }), getAll: () => [], registerProvider: vi.fn(), refresh: vi.fn(),
  }) }));
const roots: string[] = [];
const signal = new AbortController().signal;
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const run = { kind: "planning", projectId: "p", runId: `ccc-plan:${"a".repeat(24)}`, planningTaskId: "FN-1", revision: 1,
  state: "running", mode: "spec", budgetProfile: "standard", deadlineAt: "2099-01-01T00:00:00.000Z", grantDigest: hash("grant"),
  controlSeq: 0, importId: null, runtimeDistManifestSha256: hash("runtime") } as CccPlanningRunCustody;
function packetArtifact(key: string, text: string, kind: string, roleId = "controller") {
  const slot = decodeCccPlanningArtifactKey(key);
  if (!slot) throw new Error("invalid packet fixture key");
  return { text, record: { key, envelope: { artifactKey: key, runId: run.runId, runRevision: slot.runRevision,
    stageId: slot.stageId, kind, status: "complete", inputs: [], outputDigest: hash(text),
    producer: { kind: roleId === "controller" ? "controller" : "model", roleId, instanceId: "packet-fixture" } } } };
}
async function root() { const dir = await mkdtemp(join(tmpdir(), "ccc-sf-test-")); roots.push(dir); return dir; }
afterEach(async () => { await Promise.all(roots.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))); });
async function fixture() {
  const dir = await root();
  const repository = join(dir, "repo");
  await mkdir(repository);
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=SF Fixture", "-c", "user.email=sf@example.invalid", "-c", "core.hooksPath=/dev/null", ...args], { cwd: repository, encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } }).trim();
  git("init", "--quiet");
  await writeFile(join(repository, ".gitignore"), ".env\nignored.txt\n");
  await writeFile(join(repository, "base.txt"), "admitted base line\n");
  await writeFile(join(repository, ".ENV.secret"), "secret tracked\n");
  await writeFile(join(repository, "ignored.txt"), "ignored tracked\n");
  git("add", "base.txt", ".gitignore", ".ENV.secret");
  git("add", "-f", "ignored.txt");
  git("commit", "--quiet", "-m", "base");
  const admittedBase = git("rev-parse", "HEAD");
  const admittedTree = git("rev-parse", "HEAD^{tree}");
  await writeFile(join(repository, ".env"), "LOCAL_SECRET=do-not-export\n");
  git("remote", "add", "origin", "https://example.invalid/private.git");
  await writeFile(join(repository, "writer.txt"), "writer candidate only\n");
  git("add", "writer.txt");
  git("commit", "--quiet", "-m", "writer");
  return { dir, repository, admittedBase, admittedTree, commit: git("rev-parse", "HEAD"), tree: git("rev-parse", "HEAD^{tree}"), signal };
}
describe("sealed planning sessions (card SF)", () => {
  it("exports only regular admitted tracked files, excluding git configuration, ignored files and case-folded secret names", async () => {
    const f = await fixture();
    const out = await createCccPlanningRepositorySnapshot({ ...f, destination: join(f.dir, "base"), readSnapshot: { kind: "admitted-base" } });
    expect(await readdir(out)).toEqual([".gitignore", "base.txt"]);
    expect(await readFile(join(out, "base.txt"), "utf8")).toBe("admitted base line\n");
  });
  it("reads the exact candidate commit and tree, and refuses a forged tree before creating a snapshot", async () => {
    const f = await fixture();
    const out = await createCccPlanningRepositorySnapshot({ ...f, destination: join(f.dir, "candidate"), readSnapshot: { kind: "candidate", commit: f.commit, tree: f.tree } });
    expect(await readFile(join(out, "writer.txt"), "utf8")).toBe("writer candidate only\n");
    await expect(createCccPlanningRepositorySnapshot({ ...f, destination: join(f.dir, "forged"), readSnapshot: { kind: "candidate", commit: f.commit, tree: f.admittedTree } })).rejects.toThrow("commit/tree mismatch");
    await expect(readdir(join(f.dir, "forged"))).rejects.toMatchObject({ code: "ENOENT" });
  });
  it("seals independent designer packets while the adversary receives both admitted designs", async () => {
    const dir = await root();
    const a = { artifactKey: "cccplan-r001-design-a-v01", digest: hash("design a") };
    const b = { artifactKey: "cccplan-r001-design-b-v01", digest: hash("design b") };
    const read = vi.fn(async (_task, key: string) => packetArtifact(key, key === a.artifactKey ? "design a" : "design b", "design_alternative", key === a.artifactKey ? "designer-a" : "designer-b"));
    const artifacts = { readCccPlanningArtifact: read } as never;
    const out = await createCccPlanningPacketDirectory({ run, roleId: "designer-b", inputs: [b], destination: join(dir, "b"), artifacts });
    expect(await readdir(out)).toEqual([`${b.artifactKey}.md`]);
    expect(read).not.toHaveBeenCalledWith(run.planningTaskId, a.artifactKey, expect.anything());
    await expect(createCccPlanningPacketDirectory({ run, roleId: "designer-b", inputs: [a], destination: join(dir, "bad"), artifacts })).rejects.toThrow("independent designer");
    const both = await createCccPlanningPacketDirectory({ run, roleId: "product-adversary", inputs: [a, b], destination: join(dir, "both"), artifacts });
    expect(await readdir(both)).toEqual([`${a.artifactKey}.md`, `${b.artifactKey}.md`]);
  });
  it("admits only the three exact immutable revision-one admission roots after an answer revision and refuses stale derived artifacts", async () => {
    const dir = await root();
    const kinds = ["original_request", "admission_grant", "authority_receipt"];
    const refs = kinds.map((kind, index) => ({ artifactKey: `cccplan-r001-admission-root${index}-v01`, digest: hash(kind) }));
    const artifacts = { readCccPlanningArtifact: vi.fn(async (_task, key: string) => { const index = refs.findIndex((ref) => ref.artifactKey === key);
      return index >= 0 ? packetArtifact(key, kinds[index]!, kinds[index]!) : packetArtifact(key, "stale", "acceptance_cases", "intent-assessor"); }) } as never;
    const revised = { ...run, revision: 2 };
    const out = await createCccPlanningPacketDirectory({ run: revised, roleId: "intent-assessor", inputs: refs, destination: join(dir, "roots"), artifacts });
    expect((await readdir(out)).length).toBe(3);
    await expect(createCccPlanningPacketDirectory({ run: revised, roleId: "intent-assessor", inputs: [{ artifactKey: "cccplan-r001-intent-cases-v01", digest: hash("stale") }], destination: join(dir, "stale"), artifacts })).rejects.toThrow("input provenance is stale or invalid");
    await expect(readdir(join(dir, "stale"))).rejects.toMatchObject({ code: "ENOENT" });
    const forged = { readCccPlanningArtifact: async () => packetArtifact(refs[0]!.artifactKey, kinds[0]!, "research_evidence") } as never;
    await expect(createCccPlanningPacketDirectory({ run: revised, roleId: "intent-assessor", inputs: [refs[0]!], destination: join(dir, "forged"), artifacts: forged })).rejects.toThrow("input provenance is stale or invalid");
    await expect(readdir(join(dir, "forged"))).rejects.toMatchObject({ code: "ENOENT" });
  });
  it("refuses artifact digest or run drift before exposing any packet", async () => {
    const dir = await root();
    const ref = { artifactKey: "cccplan-r001-design-a-v01", digest: hash("expected") };
    const artifacts = { readCccPlanningArtifact: vi.fn(async () => ({ text: "changed", record: { envelope: { runId: run.runId, runRevision: 1, outputDigest: ref.digest } } })) } as never;
    await expect(createCccPlanningPacketDirectory({ run, roleId: "product-adversary", inputs: [ref], destination: join(dir, "bad"), artifacts })).rejects.toThrow("digest mismatch");
    await expect(readdir(join(dir, "bad"))).rejects.toMatchObject({ code: "ENOENT" });
  });
});
async function factoryFixture(roleId: CccPlanningSessionOpen["roleId"] = "acceptance-reviewer") {
  const f = await fixture();
  const role = cccPlanningRole(roleId);
  let agentOptions: AgentOptions | undefined;
  const facts = vi.fn(async () => undefined);
  const prompt = vi.fn(async () => undefined);
  const dispose = vi.fn(async () => undefined);
  const abort = vi.fn(async () => undefined);
  const state = { errorMessage: "" };
  const listeners = new Set<(event: { type: string; toolName?: string; isError?: boolean }) => void>();
  const publication: CccPlanningRolePublication = { systemPrompt: "sealed test role", promptDigest: hash(canonicalCccPrdJson({ systemPrompt: "sealed test role", prompt: "inspect" })), promptVersion: "test.v1",
    allowedKinds: role.roleClass === "critic" ? [] : ["design_alternative"], contentSchemas: { "test.v1": () => [] }, requirementIds: null, reviewedPaths: ["base.txt"],
    publishSubmission: vi.fn(async () => ({ artifactKey: "cccplan-r001-design-a-v01", digest: hash("published") })),
    publishVerdict: vi.fn(async () => ({ artifactKey: "cccplan-r001-intent-review-v01", digest: hash("verdict") })) };
  const options: CccPlanningSessionFactoryOptions = { profile: "ccc-fusion", scratchRoot: f.dir,
    ledger: { createCccPlanningAttemptController: vi.fn(() => ({ preDispatch: vi.fn(), reconcile: vi.fn(async (input) => ({ ...input, state: input.outcome,
          terminal: { kind: "reconciled", state: input.outcome, evidenceDigest: input.evidenceDigest, observerId: input.observerId, effectiveRoute: input.effectiveRoute } })) })) } as never,
    artifacts: { readCccPlanningArtifact: vi.fn() }, resolveTarget: async () => ({ ...f, policyDigest: hash("policy") }),
    resolveProvider: async () => "omniroute-pinned", resolveRole: async () => publication,
    createStreamGuard: vi.fn(() => ({ observeDelta: () => ({ degenerate: false }), observeMessage: () => ({ degenerate: false }) })), providerPinCheck: vi.fn(), recordAttemptFact: facts,
    createAgent: vi.fn(async (o) => { agentOptions = o; return { session: { prompt, dispose, abort, state, subscribe: (listener: (event: { type: string; toolName?: string; isError?: boolean }) => void) => { listeners.add(listener); return () => listeners.delete(listener); }, model: { provider: o.defaultProvider, id: o.defaultModelId } } } as never; }),
  };
  const open: CccPlanningSessionOpen = { run, stageId: role.stageId as CccPlanningSessionOpen["stageId"], roleId, lineageId: "lineage", nodeAttemptOrdinal: 1,
    phase: role.phase as "planning", fence: { kind: "planning", workItemId: "w", runId: run.runId, attempt: 1, leaseOwner: "owner", originTaskId: run.planningTaskId }, inputs: [], readSnapshot: { kind: "admitted-base" }, signal };
  return { ...f, options, open, publication, facts, prompt, dispose, abort, state, listeners, getAgentOptions: () => agentOptions! };
}

const piDir = realpathSync(fileURLToPath(new URL("../../node_modules/@earendil-works/pi-coding-agent", import.meta.url)));
const { agentLoop } = await import(pathToFileURL(join(piDir, "..", "pi-agent-core", "dist", "agent-loop.js")).href);
const loopUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
type ScriptedCall = { name: string; arguments: Record<string, unknown> };
async function runScriptedPlanningLoop(f: Awaited<ReturnType<typeof factoryFixture>>, session: Awaited<ReturnType<ReturnType<typeof createCccPlanningSessionFactory>["open"]>>,
  turns: readonly (readonly ScriptedCall[])[]) {
  let providerCalls = 0;
  const stop = new AbortController();
  f.abort.mockImplementation(async () => { stop.abort(); });
  f.prompt.mockImplementationOnce(async () => {
    const options = f.getAgentOptions();
    const binding = options.cccProviderAttemptBinding!;
    const stream = async () => {
      try {
        await binding.controller.preDispatch({ providerId: session.binding.providerId, modelId: session.binding.modelId,
          transport: "pi", turnKey: binding.turnKey, dispatchKey: `pi-stream:${providerCalls + 1}` });
      } catch (error) {
        // Match the native stream adapter: refused dispatch is an error event, never a rejected stream factory promise.
        f.state.errorMessage = (error as Error).message;
        const refused = createAssistantMessageEventStream();
        queueMicrotask(() => { refused.push({ type: "error", reason: "error", error: { role: "assistant", content: [], api: "openai-completions",
          provider: session.binding.providerId, model: session.binding.modelId, usage: loopUsage, stopReason: "error", errorMessage: f.state.errorMessage, timestamp: Date.now() } } as never); refused.end(); });
        return refused;
      }
      providerCalls += 1;
      const [family, ...model] = session.binding.modelId.split("/");
      const route = { effectiveProvider: session.binding.providerId, effectiveModel: session.binding.modelId, usage: null, cost: { kind: "unknown", reason: "fixture" }, receiptSource: "none", omniRoute: { final: { provider: family, model: model.join("/") } } };
      await binding.controller.reconcile({ binding: session.binding, attemptKey: `attempt-${providerCalls}`, controllerToken: "controller", taskId: run.planningTaskId,
        turnKey: binding.turnKey, dispatchKey: `pi-stream:${providerCalls}`, outcome: "committed", observerId: "pi", evidenceDigest: hash("evidence"), effectiveRoute: route } as never);
      const calls = turns[providerCalls - 1] ?? [];
      const stopReason = calls.length ? "toolUse" : "stop";
      const message = { role: "assistant", content: calls.length ? calls.map((call, i) => ({ type: "toolCall", id: `call-${providerCalls}-${i}`, ...call })) : [{ type: "text", text: "done" }],
        api: "openai-completions", provider: "omniroute-pinned", model: "minimax/MiniMax-M3", usage: loopUsage, stopReason, timestamp: Date.now() };
      const result = createAssistantMessageEventStream();
      queueMicrotask(() => { result.push({ type: "done", reason: stopReason, message } as never); result.end(); });
      return result;
    };
    for await (const event of agentLoop([{ role: "user", content: "inspect", timestamp: Date.now() }], { systemPrompt: "sealed test", messages: [], tools: options.customTools },
      { model: { id: "minimax/MiniMax-M3", provider: "omniroute-pinned", api: "openai-completions" }, convertToLlm: (messages: unknown[]) => messages }, stop.signal, stream)) {
      for (const listener of f.listeners) listener(event);
    }
  });
  const result = await session.run("inspect");
  return { providerCalls, result };
}

describe("planning completion through the real Pi loop", () => {
  it("counts distinct required artifacts, supports intent alternatives and records only fixed diagnostic fields", () => {
    const stop = vi.fn();
    const progress = createCccPlanningSessionProgress({ toolNames: ["read"], allowedKinds: ["decision_record", "final_prd"],
      completionAlternatives: [{ decision_record: 2, final_prd: 1 }], stop });
    progress.artifact("decision_record", "one", "complete");
    progress.artifact("decision_record", "one", "complete");
    progress.artifact("final_prd", "prd", "complete");
    expect(stop).not.toHaveBeenCalled();
    progress.artifact("decision_record", "two", "complete");
    expect(stop).toHaveBeenCalledTimes(1);
    progress.observe({ type: "tool_execution_end", toolName: "outside/private/path", isError: true });
    expect(progress.summary()).toEqual({ providerCalls: 0, artifactCount: 3, verdictCount: 0, completed: true,
      tools: [{ name: "unissued", succeeded: 0, failed: 1 }] });
    const question = createCccPlanningSessionProgress({ toolNames: [], allowedKinds: ["decision_request", "acceptance_cases"],
      completionAlternatives: [{ decision_request: 1 }, { acceptance_cases: 1 }], stop });
    question.artifact("decision_request", "question", "complete");
    expect(question.completed).toBe(true);
  });
  it("finishes research after twelve useful reads and durable evidence without a follow-up provider call", async () => {
    const f = await factoryFixture("researcher");
    const publication = { ...f.publication, allowedKinds: ["research_evidence"] as const,
      additionalTools: () => createCccPlanningResearchTools({ open: f.open, ledger: f.options.ledger as never, artifacts: f.options.artifacts as never }) };
    const session = await createCccPlanningSessionFactory({ ...f.options, resolveRole: async () => publication }).open(f.open);
    const turns = [...Array.from({ length: 12 }, () => [{ name: "read", arguments: { path: "repository/base.txt" } }]),
      [{ name: "ccc_submit_artifact", arguments: { kind: "research_evidence", contentSchema: "test.v1", content: { type: "text", text: "Repository facts: the admitted file exists. Public facts: none. Unknowns: none." }, status: "complete" } }]];
    const result = await runScriptedPlanningLoop(f, session, turns);
    expect(result.providerCalls).toBe(13);
    expect(publication.publishSubmission).toHaveBeenCalledTimes(1);
    expect(f.facts).toHaveBeenCalledWith(expect.objectContaining({ kind: "session-summary", providerCalls: 13, artifactCount: 1, verdictCount: 0, completed: true,
      tools: [{ name: "ccc_submit_artifact", succeeded: 1, failed: 0 }, { name: "read", succeeded: 12, failed: 0 }] }));
    expect(f.dispose).toHaveBeenCalledTimes(1);
    expect(f.listeners.size).toBe(0);
  });
  it("keeps invalid submission repairable and waits for every required output before completing", async () => {
    const f = await factoryFixture("execution-planner");
    const publication = { ...f.publication, allowedKinds: ["task_plan", "routing_plan"] as const };
    const session = await createCccPlanningSessionFactory({ ...f.options, resolveRole: async () => publication }).open(f.open);
    const submit = (kind: string, contentSchema = "test.v1") => ({ name: "ccc_submit_artifact", arguments: { kind, contentSchema, content: { type: "json", value: {} }, status: "complete" } });
    const result = await runScriptedPlanningLoop(f, session, [[submit("task_plan", "wrong")], [submit("task_plan")], [submit("routing_plan")]]);
    expect(result.providerCalls).toBe(3);
    expect(publication.publishSubmission).toHaveBeenCalledTimes(2);
    expect(f.facts).toHaveBeenCalledWith(expect.objectContaining({ kind: "session-summary", artifactCount: 2, completed: true,
      tools: [{ name: "ccc_submit_artifact", succeeded: 2, failed: 1 }] }));
    expect(JSON.stringify(f.facts.mock.calls)).not.toContain("wrong");
  });
  it("finishes a durably published critic verdict without a follow-up provider call", async () => {
    const f = await factoryFixture();
    const session = await createCccPlanningSessionFactory(f.options).open(f.open);
    const result = await runScriptedPlanningLoop(f, session, [[{ name: "ccc_submit_verdict", arguments: { verdict: "accept", findings: [] } }]]);
    expect(result.providerCalls).toBe(1);
    expect(f.publication.publishVerdict).toHaveBeenCalledTimes(1);
    expect(f.facts).toHaveBeenCalledWith(expect.objectContaining({ kind: "session-summary", verdictCount: 1, completed: true }));
  });
  it("does not reserve or run tools after a completed mixed batch and preserves external cancellation", async () => {
    const f = await factoryFixture("designer-a");
    const session = await createCccPlanningSessionFactory(f.options).open(f.open);
    const submit = { name: "ccc_submit_artifact", arguments: { kind: "design_alternative", contentSchema: "test.v1", content: { type: "text", text: "Design" }, status: "complete" } };
    const result = await runScriptedPlanningLoop(f, session, [[{ name: "read", arguments: { path: "repository/base.txt" } }, submit,
      { name: "read", arguments: { path: "../forbidden" } }]]);
    expect(result.providerCalls).toBe(1);
    expect(vi.mocked(f.options.ledger.createCccPlanningAttemptController).mock.results[0]!.value.preDispatch).toHaveBeenCalledTimes(1);
    expect(f.facts).toHaveBeenCalledWith(expect.objectContaining({ kind: "session-summary", providerCalls: 1, completed: true,
      tools: [{ name: "ccc_submit_artifact", succeeded: 1, failed: 0 }, { name: "read", succeeded: 1, failed: 0 }] }));
    const cancelled = await factoryFixture("designer-a");
    const controller = new AbortController();
    vi.mocked(cancelled.publication.publishSubmission).mockImplementation(async () => { controller.abort(new Error("operator cancelled")); return { artifactKey: "published", digest: hash("published") }; });
    const active = await createCccPlanningSessionFactory(cancelled.options).open({ ...cancelled.open, signal: controller.signal });
    await expect(runScriptedPlanningLoop(cancelled, active, [[submit]])).rejects.toThrow("operator cancelled");
    expect(cancelled.dispose).toHaveBeenCalledTimes(1);
  });
});
describe("native bound session composition (card SF)", () => {
  it("refuses an absent CCC profile before resolving or writing a target", async () => {
    const f = await factoryFixture();
    const resolveTarget = vi.fn(f.options.resolveTarget);
    await expect(createCccPlanningSessionFactory({ ...f.options, profile: "", resolveTarget }).open(f.open)).rejects.toThrow("CCC_FUSION_PROFILE");
    expect(resolveTarget).not.toHaveBeenCalled();
  });
  it("offers exactly the issued critic tools over the sealed snapshot and binds the provider, receipt adapter and schema digest", async () => {
    const f = await factoryFixture();
    const session = await createCccPlanningSessionFactory(f.options).open(f.open);
    const options = f.getAgentOptions();
    const policy = options.cccProviderAttemptBinding!.toolPolicy!;
    expect(options.customTools!.map((t) => t.name).sort()).toEqual(["ccc_submit_verdict", "find", "grep", "ls", "read"]);
    expect(policy.allowedTools).toEqual(options.customTools!.map((t) => t.name).sort());
    expect(policy.writeRoots).toEqual([]);
    expect(options.cccConfinement!.bash).toBeNull();
    expect(session.binding.providerId).toBe(options.defaultProvider);
    expect(session.binding.modelId).toBe(options.defaultModelId);
    expect(options.cccProviderAttemptBinding!.receiptAdapterId).toBe("terminal-route-sse-comments.v1");
    expect(session.binding.toolsetDigest).toBe(policy.toolsetDigest);
    expect(options.cccStreamGuard).toBeDefined();
    expect(f.options.createStreamGuard).toHaveBeenCalledTimes(1);
    expect(options.cccProviderPinCheck).toBe(f.options.providerPinCheck);
    const read = options.customTools!.find((t) => t.name === "read")!;
    const result = await read.execute("read-base", { path: "repository/base.txt" } as never);
    expect(JSON.stringify(result)).toContain("admitted base line");
    await session.run("inspect");
    expect(f.dispose).toHaveBeenCalledTimes(1);
    await session.dispose();
    expect(f.dispose).toHaveBeenCalledTimes(1);
  });
  it("preserves an iteration-cap refusal even when Pi swallows the typed dispatch error", async () => {
    const f = await factoryFixture();
    const limit = new CccProviderAttemptLimitError("iteration-cap", "fixed fixture limit");
    vi.mocked(f.options.ledger.createCccPlanningAttemptController).mockImplementation(() => ({
      preDispatch: async () => { throw limit; }, reconcile: vi.fn(),
    }) as never);
    const session = await createCccPlanningSessionFactory(f.options).open(f.open);
    f.prompt.mockImplementationOnce(async () => {
      const binding = f.getAgentOptions().cccProviderAttemptBinding!;
      try { await binding.controller.preDispatch({ providerId: session.binding.providerId, modelId: session.binding.modelId,
        transport: "pi", turnKey: binding.turnKey, dispatchKey: "pi-stream:12" }); } catch { /* Pi converts this to session state. */ }
    });
    await expect(session.run("inspect")).rejects.toBe(limit);
    expect(f.dispose).toHaveBeenCalledTimes(1);
  });
  it("refuses publication before an acknowledged terminal receipt, then records its actual producer after reconciliation", async () => {
    const f = await factoryFixture("designer-a");
    const session = await createCccPlanningSessionFactory(f.options).open(f.open);
    const options = f.getAgentOptions();
    const submit = options.customTools!.find((t) => t.name === "ccc_submit_artifact")!;
    const args = { kind: "design_alternative", contentSchema: "test.v1", content: { type: "json", value: {} }, status: "complete" };
    await expect(submit.execute("early", args as never)).rejects.toThrow("terminal receipt");
    expect(f.publication.publishSubmission).not.toHaveBeenCalled();
    const route = { effectiveProvider: session.binding.providerId, effectiveModel: session.binding.modelId, usage: null, cost: { kind: "unknown", reason: "fixture" }, receiptSource: "none", omniRoute: { final: { provider: "minimax", model: "MiniMax-M3" } } };
    await options.cccProviderAttemptBinding!.controller.reconcile({ binding: session.binding, attemptKey: "attempt", controllerToken: "controller", taskId: run.planningTaskId, semanticTaskId: "lineage", campaignDeadlineAt: run.deadlineAt, turnKey: options.cccProviderAttemptBinding!.turnKey, dispatchKey: "pi-stream:1", attemptOrdinal: 1, requestCount: 1, workItemFence: { workItemId: "w", runId: run.runId, attempt: 1 }, outcome: "committed", observerId: "pi", evidenceDigest: hash("evidence"), effectiveRoute: route } as never);
    await submit.execute("late", args as never);
    expect(f.publication.publishSubmission).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ producer: expect.objectContaining({ attemptRef: "attempt", requestedModel: session.binding.modelId, resolvedModel: "minimax/MiniMax-M3", routeReceiptDigest: hash(canonicalCccPrdJson(route.omniRoute)) }) }));
    await session.dispose();
  });
  it("candidate reviewers read writer-only bytes through confined tools while planning sessions see only the admitted base", async () => {
    const f = await factoryFixture("final-judge");
    const session = await createCccPlanningSessionFactory(f.options).open({ ...f.open, readSnapshot: { kind: "candidate", commit: f.commit, tree: f.tree } });
    const read = f.getAgentOptions().customTools!.find((tool) => tool.name === "read")!;
    expect(JSON.stringify(await read.execute("candidate", { path: "repository/writer.txt" } as never))).toContain("writer candidate only");
    await session.dispose();
    const planning = await factoryFixture();
    const base = await createCccPlanningSessionFactory(planning.options).open(planning.open);
    await expect(planning.getAgentOptions().customTools!.find((tool) => tool.name === "read")!.execute("base", { path: "repository/writer.txt" } as never)).rejects.toThrow();
    await base.dispose();
  });
  it("uses stable repository and packet prefixes without exposing their parent as a read root", async () => {
    const f = await factoryFixture();
    const session = await createCccPlanningSessionFactory(f.options).open(f.open);
    const options = f.getAgentOptions();
    expect(options.cwd).toMatch(/ccc-planning-session-[^/]+\/view$/);
    expect(options.cccProviderAttemptBinding!.toolPolicy!.readRoots).not.toContain(options.cwd);
    const read = options.customTools!.find((tool) => tool.name === "read")!;
    expect(JSON.stringify(await read.execute("fixed-prefix", { path: "repository/base.txt" } as never))).toContain("admitted base line");
    await session.dispose();
  });
  it("refuses scratch inside the admitted target before writing any session directory", async () => {
    const f = await factoryFixture();
    const before = await readdir(f.repository);
    await expect(createCccPlanningSessionFactory({ ...f.options, scratchRoot: f.repository }).open(f.open)).rejects.toThrow("scratch must be outside");
    expect(await readdir(f.repository)).toEqual(before);
  });
  it("attempts native dispose even when abort fails and refuses an unconfirmed session closure", async () => {
    const f = await factoryFixture();
    f.abort.mockRejectedValueOnce(new Error("fixture abort failed"));
    const session = await createCccPlanningSessionFactory(f.options).open(f.open);
    await expect(session.dispose()).rejects.toThrow("session closure unconfirmed");
    expect(f.dispose).toHaveBeenCalledTimes(1);
    expect(f.facts).toHaveBeenCalledWith({ kind: "confinement-closure-unconfirmed", runId: run.runId, turnKey: expect.any(String) });
    expect((await readdir(f.options.scratchRoot)).length).toBeGreaterThan(0);
  });
  it("refuses changed prompts and refuses candidate access for ordinary planning roles", async () => {
    const f = await factoryFixture();
    const session = await createCccPlanningSessionFactory(f.options).open(f.open);
    await expect(session.run("drifted prompt")).rejects.toThrow("prompt digest");
    expect(f.dispose).toHaveBeenCalledTimes(1);
    await expect(createCccPlanningSessionFactory(f.options).open({ ...f.open, readSnapshot: { kind: "candidate", commit: f.commit, tree: f.tree } })).rejects.toThrow("candidate snapshot");
    expect(cccPlanningSessionPromptDigest("sealed test role", "inspect")).toBe(f.publication.promptDigest);
  });
  it("rejects publication kinds outside the stage and a writer outside preflight", async () => {
    const f = await factoryFixture();
    await expect(createCccPlanningSessionFactory({ ...f.options, resolveRole: async () => ({ ...f.publication, allowedKinds: ["final_judgment"] }) }).open(f.open)).rejects.toThrow("stage kinds");
    const writer = await factoryFixture("preflight-writer");
    await expect(createCccPlanningSessionFactory(writer.options).open(writer.open)).rejects.toThrow("preflight writer");
  });
});
async function preflightFixture(closure: "confirmed" | "unconfirmed") {
  const f = await factoryFixture("preflight-writer");
  const shellDispose = vi.fn(async () => ({ closure }));
  const shellExec = vi.fn(async () => ({ exitCode: 0 }));
  const options = { ...f.options, preflightShell: { qualification: { receiptSha256: hash("qualified"), profileTemplateSha256: hash("profile"), osBuild: "fixture" },
      limits: { wallMsCeiling: 600000, cpuSeconds: 600, fileSizeBlocks: 2048, maxOutputBytes: 1048576, maxReapPasses: 20 } },
    createShell: () => ({ exec: shellExec, dispose: shellDispose }),
    resolveRole: async () => ({ ...f.publication, allowedKinds: [], promptDigest: hash(canonicalCccPrdJson(["probe 1", "probe 2", "probe 3"].map((prompt) => cccPlanningSessionPromptDigest(f.publication.systemPrompt, prompt)))), acceptedPromptDigests: ["probe 1", "probe 2", "probe 3"].map((prompt) => cccPlanningSessionPromptDigest(f.publication.systemPrompt, prompt)),
      additionalTools: (abortTurn: () => void) => [createCccProbeEchoTool({ expected: { exact: "yes" }, onObservation: () => undefined, abortTurn })] }),
  };
  return { ...f, options, open: { ...f.open, preflight: true }, shellDispose, shellExec };
}
describe("session lifecycle and native default (card SF)", () => {
  it("disposes a confined shell exactly once and records unconfirmed closure as a fixed attempt fact while failing closed", async () => {
    const f = await preflightFixture("unconfirmed");
    const session = await createCccPlanningSessionFactory(f.options).open(f.open);
    await expect(session.dispose()).rejects.toThrow("confinement closure unconfirmed");
    await expect(session.dispose()).rejects.toThrow("confinement closure unconfirmed");
    expect(f.shellDispose).toHaveBeenCalledTimes(1);
    expect(f.facts).toHaveBeenCalledWith({ kind: "confinement-closure-unconfirmed", runId: run.runId, turnKey: expect.any(String) });
    expect(f.shellExec.mock.calls[0]![0]).toContain("BASH_ENV");
  });
  it("keeps one preflight session for three serial probes and retains fixture custody until explicit confirmed disposal", async () => {
    const f = await preflightFixture("confirmed");
    const session = await createCccPlanningSessionFactory(f.options).open(f.open);
    await session.run("probe 1");
    expect(f.shellDispose).not.toHaveBeenCalled();
    await session.run("probe 2");
    expect(f.shellDispose).not.toHaveBeenCalled();
    await session.run("probe 3");
    expect(f.shellDispose).not.toHaveBeenCalled();
    await session.dispose();
    expect(f.shellDispose).toHaveBeenCalledTimes(1);
    expect(f.facts.mock.calls.flat()).not.toContainEqual(expect.objectContaining({ kind: "confinement-closure-unconfirmed" }));
  });
  it("real native preflight shell reads the sealed packet and writes only disposable scratch through the compatibility toolchain", async () => {
    const f = await preflightFixture("confirmed");
    const text = "sealed packet control";
    const ref = { artifactKey: "cccplan-r001-admission-request-v01", digest: hash(text) };
    const artifacts = { readCccPlanningArtifact: async () => packetArtifact(ref.artifactKey, text, "original_request") } as never;
    let fixturePath = "";
    const session = await createCccPlanningSessionFactory({ ...f.options, artifacts, createShell: undefined,
      prepareSession: async (_open, roots) => { fixturePath = join(roots.writeRoots[0]!, "probe.txt"); await writeFile(fixturePath, "before exact edit"); },
      preflightShell: { ...f.options.preflightShell, qualification: { receiptSha256: hash("native fixture qualification"), profileTemplateSha256: CCC_WRITER_SHELL_PROFILE_TEMPLATE_SHA256, osBuild: readCccConfinementOsBuild() } },
    }).open({ ...f.open, inputs: [ref] });
    try {
      const tools = f.getAgentOptions().customTools!;
      const bash = tools.find((tool) => tool.name === "bash")!;
      const write = tools.find((tool) => tool.name === "write")!;
      const edit = tools.find((tool) => tool.name === "edit")!;
      await edit.execute("exact-edit", { path: "scratch/probe.txt", edits: [{ oldText: "before exact edit", newText: "after exact edit" }] } as never);
      expect(await readFile(fixturePath, "utf8")).toBe("after exact edit");
      const result = await bash.execute("native-shell", { command: `cat packet/${ref.artifactKey}.md; printf shell-ok > scratch/shell.txt`, timeout: 30 } as never);
      expect(JSON.stringify(result)).toContain(text);
      await write.execute("scratch-write", { path: "scratch/tool.txt", content: "scratch control" } as never);
      const read = tools.find((tool) => tool.name === "read")!;
      expect(JSON.stringify(await read.execute("scratch-read", { path: "scratch/tool.txt" } as never))).toContain("scratch control");
      await expect(write.execute("repository-write", { path: "repository/base.txt", content: "forbidden" } as never)).rejects.toThrow();
      expect(await readFile(join(f.repository, "base.txt"), "utf8")).toBe("admitted base line\n");
    }
    finally {
      await session.dispose();
    }
    expect(f.facts.mock.calls.flat()).toContainEqual(expect.objectContaining({ kind: "shell-first-exec", elapsedMs: expect.any(Number) }));
    console.info("SF_NATIVE_FIRST_EXEC", JSON.stringify(f.facts.mock.calls.flat().find((fact) => fact.kind === "shell-first-exec")));
  });
  it("uses real createFnAgent by default and preserves its final offered critic toolset with no extensions or MCP", async () => {
    const f = await factoryFixture();
    const dispose = vi.fn();
    vi.mocked(createAgentSession).mockResolvedValueOnce({ session: { model: { provider: "omniroute-pinned", id: "minimax/MiniMax-M3" }, prompt: vi.fn(), subscribe: vi.fn(), abort: vi.fn(), dispose } } as never);
    const session = await createCccPlanningSessionFactory({ ...f.options, createAgent: undefined }).open(f.open);
    const native = vi.mocked(createAgentSession).mock.calls.at(-1)![0]!;
    expect(native.customTools!.map((t) => t.name)).toEqual(["ccc_submit_verdict", "find", "grep", "ls", "read"]);
    expect(native.tools).toEqual(["ccc_submit_verdict", "find", "grep", "ls", "read"]);
    expect(native.model).toMatchObject({ provider: session.binding.providerId, id: session.binding.modelId });
    expect(f.options.providerPinCheck).toHaveBeenCalledTimes(1);
    await expect(session.run("inspect")).rejects.toThrow("terminal SSE route receipt missing");
    expect(dispose).toHaveBeenCalledTimes(1);
  });
});
