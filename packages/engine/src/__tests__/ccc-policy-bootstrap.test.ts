import { createHash } from "node:crypto";
import { mkdtemp, mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAssistantMessageEventStream, InMemoryCredentialStore, type AssistantMessage, type Context } from "@earendil-works/pi-ai";
import { createAgentSession, DefaultPackageManager, DefaultResourceLoader, ModelRuntime } from "@earendil-works/pi-coding-agent";
import { canonicalCccPrdJson, CCC_PLANNING_DENIED_NAMES } from "@fusion/core";
import { createFnAgent, attachCccProviderAttemptBoundRoute, type AgentOptions } from "../pi.js";
import { createFusionAuthStorage, createFusionModelRegistry } from "../auth-storage.js";
import { refreshFusionModelRegistry } from "../model-registry-refresh.js";
import { createCccConfinedFsOperations } from "../ccc-confinement/confined-fs-tools.js";
import { buildCccSessionToolPolicy, createCccConfinedSessionTools } from "../ccc-confinement/session-tool-policy.js";
import { createCccVerdictTool } from "../ccc-confinement/verdict-tool.js";
import { CCC_TERMINAL_ROUTE_RECEIPT_API } from "../ccc-route-receipt-adapter.js";
import { resolveSessionSkills } from "../skill-resolver.js";

const harness = vi.hoisted(() => ({ agentDir: "", root: "", hostReads: [] as string[], transport: vi.fn(), nativeOptions: vi.fn() }));
const provider = { id: "sealed-m3", name: "Sealed M3", apiType: "openai-compatible", baseUrl: "http://127.0.0.1:1/v1", modelSync: "disabled",
  headers: { "X-OmniRoute-No-Cache": "true" }, models: [{ id: "minimax/MiniMax-M3", name: "M3" }] };
const model = { provider: provider.id, id: provider.models[0]!.id, name: "offline fixture", api: CCC_TERMINAL_ROUTE_RECEIPT_API, baseUrl: provider.baseUrl,
  reasoning: false, input: ["text"], contextWindow: 128000, maxTokens: 1024, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
vi.mock("../custom-providers.js", () => ({ readCustomProviders: () => [provider] }));
// The legacy entrypoints are sentinels: never open the real credential files, even in RED.
vi.mock("../auth-storage.js", () => ({
  getHomeDir: () => { throw new Error("ambient home resolution refused by offline fixture"); },
  createFusionAuthStorage: vi.fn(() => ({})),
  createFusionModelRegistry: vi.fn(async () => ({
    modelRuntime: { getModel: () => model, hasConfiguredAuth: () => true, isUsingOAuth: () => false,
      getAuth: async () => ({ auth: { apiKey: "synthetic-legacy-auth" } }), checkAuth: async () => ({ type: "api_key", source: "fixture" }),
      stream: (...args: unknown[]) => harness.transport(...args), streamSimple: (...args: unknown[]) => harness.transport(...args) },
    find: () => model, getAll: () => [model], registerProvider: vi.fn(), refresh: vi.fn(),
  })),
}));
vi.mock("../model-registry-refresh.js", () => ({ refreshFusionModelRegistry: vi.fn(async () => undefined) }));
vi.mock("../skill-resolver.js", () => ({ resolveSessionSkills: vi.fn(() => ({ skills: [], diagnostics: [] })),
  createSkillsOverrideFromSelection: vi.fn(() => () => ({ skills: [], diagnostics: [] })) }));
vi.mock("../ccc-route-receipt-adapter.js", async (original) => ({
  ...await original<typeof import("../ccc-route-receipt-adapter.js")>(),
  streamCccTerminalRouteReceipt: (...args: unknown[]) => harness.transport(...args),
}));
vi.mock("@fusion/core", async (original) => ({
  ...await original<typeof import("@fusion/core")>(),
  getFusionAgentDir: () => harness.agentDir,
  getProjectRootFromWorktree: () => undefined,
  resolvePiExtensionProjectRoot: (cwd: string) => cwd,
}));
vi.mock("@earendil-works/pi-coding-agent", async (original) => {
  const sdk = await original<typeof import("@earendil-works/pi-coding-agent")>();
  return { ...sdk, createAgentSession: vi.fn(async (options) => { harness.nativeOptions(options); return sdk.createAgentSession(options); }) };
});
vi.mock("node:fs", async (original) => {
  const fs = await original<typeof import("node:fs")>();
  const isHostFile = (path: unknown) => /^(?:AGENTS|CLAUDE|SYSTEM|APPEND_SYSTEM)\.md$/u.test(basename(String(path)))
    || /^(?:auth|models|models-store|\.credentials)\.json$/u.test(basename(String(path)));
  return { ...fs,
    existsSync: (path: Parameters<typeof fs.existsSync>[0]) => {
      if (isHostFile(path) && !String(path).startsWith(`${harness.root}/`)) { harness.hostReads.push(String(path)); return false; }
      return fs.existsSync(path);
    },
    readFileSync: (...args: Parameters<typeof fs.readFileSync>) => {
      if (isHostFile(args[0]) && !String(args[0]).startsWith(`${harness.root}/`)) throw new Error("offline host-file read refused");
      return fs.readFileSync(...args);
    },
  };
});

const roots: string[] = [];
beforeEach(() => { vi.clearAllMocks(); harness.hostReads.length = 0; });
afterEach(async () => { vi.unstubAllEnvs(); await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });
async function fixture() {
  const root = await realpath(await mkdtemp(join(tmpdir(), "ccc-policy-bootstrap-"))); roots.push(root); harness.root = root;
  const cwd = join(root, "outer", "sealed"); harness.agentDir = join(root, "agent");
  await mkdir(cwd, { recursive: true }); await mkdir(harness.agentDir);
  await writeFile(join(root, "outer", "AGENTS.md"), "ANCESTOR_INSTRUCTION_SENTINEL");
  await writeFile(join(harness.agentDir, "CLAUDE.md"), "GLOBAL_INSTRUCTION_SENTINEL");
  await writeFile(join(harness.agentDir, "SYSTEM.md"), "GLOBAL_SYSTEM_SENTINEL");
  const confinement = { bash: null, fs: createCccConfinedFsOperations({ readRoots: [cwd], writeRoots: [], deniedNames: CCC_PLANNING_DENIED_NAMES }) };
  const verdict = createCccVerdictTool({ requirementIds: null, artifactKeys: [], reviewedPaths: null, onVerdict: vi.fn() });
  const tools = [...createCccConfinedSessionTools({ names: ["find", "grep", "ls", "read"], confinement, cwd, readRoots: [cwd], deniedNames: CCC_PLANNING_DENIED_NAMES }), verdict];
  const policy = buildCccSessionToolPolicy({ roleClass: "critic", readRoots: [cwd], writeRoots: [], tools });
  const settled = vi.fn(async (input) => ({ ...input, state: input.outcome, terminal: { kind: "reconciled", state: input.outcome, evidenceDigest: input.evidenceDigest,
    observerId: input.observerId, ...(input.effectiveRoute ? { effectiveRoute: input.effectiveRoute } : {}) } }));
  const controller = attachCccProviderAttemptBoundRoute(Object.freeze({
    preDispatch: vi.fn(async (request) => ({ kind: "dispatch-permit", scope: { ...request, state: "dispatched_unknown", attemptKey: "synthetic-attempt", taskId: "FN-SEALED", attemptOrdinal: 1,
      controllerToken: "synthetic-controller", semanticTaskId: "FN-SEALED", campaignDeadlineAt: "2099-01-01T00:00:00.000Z", requestCount: 1,
      binding: { taskId: "FN-SEALED", providerId: provider.id, modelId: model.id, transport: "pi" } } })), reconcile: settled,
  }) as never, { providerId: provider.id, modelId: model.id, transport: "pi", roleClass: "critic", toolsetDigest: policy.toolsetDigest });
  const options: AgentOptions = { cwd, systemPrompt: "SEALED_SYSTEM_PROMPT", defaultProvider: provider.id, defaultModelId: model.id,
    profile: "ccc-fusion", subscriptionReady: true, tools: "readonly", customTools: [verdict], cccConfinement: confinement,
    cccProviderPinCheck: vi.fn(), cccStreamGuard: { observeDelta: () => ({ degenerate: false }), observeMessage: () => ({ degenerate: false }) },
    cccProviderAttemptBinding: Object.freeze({ controller, turnKey: "sealed-turn", receiptAdapterId: "terminal-route-sse-comments.v1", scopeKind: "planning", toolPolicy: policy }),
  };
  harness.transport.mockImplementation((selectedModel, context: Context) => {
    const stream = createAssistantMessageEventStream();
    const message = { role: "assistant", api: selectedModel.api, provider: selectedModel.provider, model: selectedModel.id, timestamp: 0,
      content: [{ type: "text", text: "sealed response" }], stopReason: "stop", omniRoute: { provider: "minimax", model: "MiniMax-M3" },
      usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } } as AssistantMessage;
    stream.push({ type: "done", reason: "stop", message }); stream.end(message); return stream;
  });
  return { options, settled, policy };
}

describe("sealed CCC native bootstrap", () => {
  it("never hydrates ambient auth, refreshes host catalogs, or resolves ambient keys", async () => {
    const f = await fixture();
    vi.stubEnv("OPENAI_API_KEY", "SYNTHETIC_AMBIENT_KEY_MUST_NOT_RESOLVE");
    const defaultRuntime = vi.spyOn(ModelRuntime, "create");
    const defaultReload = vi.spyOn(DefaultResourceLoader.prototype, "reload");
    const packageResolve = vi.spyOn(DefaultPackageManager.prototype, "resolve");
    const credentialWrite = vi.spyOn(InMemoryCredentialStore.prototype, "modify");
    const credentialDelete = vi.spyOn(InMemoryCredentialStore.prototype, "delete");
    const agent = await createFnAgent({ ...f.options, skills: ["synthetic-host-skill"], additionalSkillPaths: [harness.agentDir] });
    try {
      expect(createFusionAuthStorage).not.toHaveBeenCalled();
      expect(createFusionModelRegistry).not.toHaveBeenCalled();
      expect(defaultRuntime).not.toHaveBeenCalled();
      expect(refreshFusionModelRegistry).not.toHaveBeenCalled();
      expect(defaultReload).not.toHaveBeenCalled();
      expect(packageResolve).not.toHaveBeenCalled();
      expect(resolveSessionSkills).not.toHaveBeenCalled();
      expect(credentialWrite).not.toHaveBeenCalled();
      expect(credentialDelete).not.toHaveBeenCalled();
      const runtime = harness.nativeOptions.mock.calls.at(-1)![0].modelRuntime;
      expect(runtime.getModels().map((candidate: { provider: string; id: string }) => [candidate.provider, candidate.id])).toEqual([[provider.id, model.id]]);
      expect(await runtime.getAuth("openai")).toBeUndefined();
      expect((await runtime.getAuth(model))?.auth.apiKey).toBe("ccc-fusion-loopback-no-auth-required");
      expect((await runtime.getAuth(model, { apiKey: "UNADMITTED_OVERRIDE", env: { OPENAI_API_KEY: "UNADMITTED_OVERRIDE" } }))?.auth.apiKey).toBe("ccc-fusion-loopback-no-auth-required");
      for (const action of [() => runtime.reloadConfig(), () => runtime.refresh(), () => runtime.setRuntimeApiKey(provider.id, "UNADMITTED_OVERRIDE"),
        () => runtime.login(provider.id, "api_key", {}), () => runtime.logout(provider.id)]) await expect(action()).rejects.toThrow("CCC_SEALED_MODEL_RUNTIME_MUTATION_REFUSED");
      expect(() => runtime.registerProvider("other", {})).toThrow("CCC_SEALED_MODEL_RUNTIME_MUTATION_REFUSED");
      expect(credentialWrite).not.toHaveBeenCalled(); expect(credentialDelete).not.toHaveBeenCalled();
    } finally { await agent.session.dispose(); defaultRuntime.mockRestore(); defaultReload.mockRestore(); packageResolve.mockRestore(); credentialWrite.mockRestore(); credentialDelete.mockRestore(); }
  });

  it("sends only the sealed prompt and exact tools through real native Pi while preserving terminal identity", async () => {
    const f = await fixture(); const agent = await createFnAgent(f.options); const prompt = "inspect the sealed packet";
    try {
      await agent.session.prompt(prompt);
      const native = harness.nativeOptions.mock.calls.at(-1)![0];
      expect(native.resourceLoader.getAgentsFiles()).toEqual({ agentsFiles: [] });
      expect(harness.hostReads).toEqual([]);
      expect(harness.transport).toHaveBeenCalledOnce();
      const [selectedModel, context] = harness.transport.mock.calls[0]!;
      expect(context.systemPrompt).toBe(f.options.systemPrompt);
      expect(JSON.stringify(context)).not.toMatch(/ANCESTOR_INSTRUCTION_SENTINEL|GLOBAL_INSTRUCTION_SENTINEL|GLOBAL_SYSTEM_SENTINEL/u);
      const digest = (value: unknown) => createHash("sha256").update(canonicalCccPrdJson(value)).digest("hex");
      expect(digest({ systemPrompt: context.systemPrompt, prompt })).toBe(digest({ systemPrompt: f.options.systemPrompt, prompt }));
      expect(context.tools.map((tool: { name: string }) => tool.name)).toEqual([...f.policy.allowedTools]);
      expect(context.messages.at(-1).content).toEqual([{ type: "text", text: prompt }]);
      expect(selectedModel).toMatchObject({ provider: provider.id, id: model.id, api: CCC_TERMINAL_ROUTE_RECEIPT_API });
      expect(f.settled).toHaveBeenCalledOnce();
      expect(f.settled.mock.calls[0]![0]).toMatchObject({ outcome: "committed", effectiveRoute: { effectiveProvider: provider.id, effectiveModel: model.id,
        omniRoute: { final: { provider: "minimax", model: "MiniMax-M3" } } } });
      expect(agent.session.messages.at(-1)).toMatchObject({ role: "assistant", stopReason: "stop", content: [{ type: "text", text: "sealed response" }] });
      expect(createAgentSession).toHaveBeenCalled();
    } finally { await agent.session.dispose(); }
  });

  it("keeps routing headers and receipt control on every native stream and completion method", async () => {
    const f = await fixture(); const agent = await createFnAgent({ ...f.options, taskId: "FN-SEALED-HEADERS" });
    try {
      const runtime = harness.nativeOptions.mock.calls.at(-1)![0].modelRuntime;
      const context = { systemPrompt: "UNADMITTED_SYSTEM_PROMPT", messages: [], tools: [] };
      const options = { apiKey: "UNADMITTED_OVERRIDE", env: { OPENAI_API_KEY: "UNADMITTED_OVERRIDE" } };
      for (const method of ["stream", "streamSimple"] as const) {
        const stream = runtime[method](model, context, options);
        for await (const _event of stream) { /* The controller observes the actual terminal event before settlement. */ }
        await stream.result();
      }
      for (const method of ["complete", "completeSimple"] as const) await runtime[method](model, context, options);
      expect(harness.transport).toHaveBeenCalledTimes(4); expect(f.settled).toHaveBeenCalledTimes(4);
      for (const [selected, request, streamOptions] of harness.transport.mock.calls) {
        expect(selected).toMatchObject({ provider: provider.id, id: model.id });
        expect(request.systemPrompt).toBe(f.options.systemPrompt);
        expect(streamOptions.apiKey).toBe("ccc-fusion-loopback-no-auth-required"); expect(streamOptions.env).toBeUndefined();
        expect(streamOptions.headers).toMatchObject({ "X-Session-Id": "FN-SEALED-HEADERS", "X-Session-Affinity": "FN-SEALED-HEADERS", "X-OmniRoute-No-Cache": "true" });
      }
    } finally { await agent.session.dispose(); }
  });
});
