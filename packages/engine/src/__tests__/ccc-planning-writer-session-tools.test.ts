import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { CCC_PLANNING_LINKED_WRITER_TOOLSET, type openCccPlanningLinkedWriterAttempt } from "@fusion/core";
import { CccConfinementClosureError } from "../ccc-confinement/confined-shell.js";
import { createCccCampaignReadyTool } from "../ccc-campaign-ready.js";
import { openCccPlanningWriterSession } from "../ccc-planning/writer-session.js";
import type { AgentOptions, CccProviderAttemptBoundRoute } from "../pi.js";
import { createAgentSession, DefaultResourceLoader, SessionManager, SettingsManager } from "@earendil-works/pi-coding-agent";
import { createAssistantMessageEventStream, type AssistantMessage } from "@earendil-works/pi-ai/compat";

vi.mock("../ccc-confinement/toolchain-discovery.js", () => ({ discoverCccToolchain: vi.fn(async () => ({})) }));
vi.mock("../ccc-confinement/shell-compat.js", () => ({ withCccShellCompat: (shell: unknown) => shell }));
vi.mock("../custom-providers.js", () => ({ readCustomProviders: () => [{ id: "pinned", name: "Pinned", apiType: "openai-compatible", baseUrl: "http://127.0.0.1:1/v1", modelSync: "disabled", models: [{ id: "minimax/MiniMax-M3", name: "M3" }] }] }));
vi.mock("@earendil-works/pi-coding-agent", async (original) => { const sdk = await original<typeof import("@earendil-works/pi-coding-agent")>(); return { ...sdk, createAgentSession: vi.fn(sdk.createAgentSession), getAgentDir: () => "/tmp/ccc-wr-isolated-agent" }; });
vi.mock("../auth-storage.js", () => ({ createFusionAuthStorage: () => ({}), createFusionModelRegistry: async () => ({
  modelRuntime: { getAuth: vi.fn(async () => ({ auth: { headers: {} } })), stream: vi.fn(), streamSimple: vi.fn(), complete: vi.fn(), completeSimple: vi.fn() },
  find: (provider: string, id: string) => ({ provider, id, name: id }), getAll: () => [], registerProvider: vi.fn(), refresh: vi.fn(),
}) }));
const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))); });
async function fixture(unconfirmed = false, execError = false) {
  const root = await mkdtemp(join(tmpdir(), "ccc-wr-test-")); roots.push(root);
  const worktree = join(root, "worktree"), fusionDir = join(root, "fusion");
  await mkdir(join(worktree, "src"), { recursive: true }); await mkdir(fusionDir);
  await writeFile(join(worktree, "src", "main.ts"), "admitted"); await writeFile(join(worktree, "outside.txt"), "outside");
  const record = { passes: 2, killed: [1234], persistent: [5678] };
  const shell = { exec: vi.fn(async () => { if (execError) throw new CccConfinementClosureError(record, "fixture survivor"); return { exitCode: 0 }; }),
    dispose: vi.fn(async () => ({ closure: unconfirmed ? "unconfirmed" : "confirmed" })) };
  let agentOptions: AgentOptions | undefined;
  const abort = vi.fn(async () => undefined), dispose = vi.fn();
  const controller = Object.freeze({ preDispatch: vi.fn(), reconcile: vi.fn() });
  const openAttempt = vi.fn(async (digest: string) => ({ turnKey: "writer-turn:2", dispatchAttemptOrdinal: 2,
    route: { providerId: "pinned", modelId: "minimax/MiniMax-M3", transport: "pi", roleClass: "writer", toolsetDigest: digest } }));
  let complete = false;
  const ready = createCccCampaignReadyTool({ mode: "phase-signal", signalPhaseCompletion: () => { complete = true; } });
  const createAgent = vi.fn(async (options: AgentOptions) => { agentOptions = options; return { session: { model: { provider: "pinned", id: "minimax/MiniMax-M3" }, abort, dispose,
    prompt: async () => { try { await options.customTools!.find((t) => t.name === "bash")!.execute("bash", { command: "echo test" } as never); } catch { /* Pi presents tool errors to its loop. */ }
      await ready.execute("ready", {} as never); }, } } as never; });
  const input = { worktreePath: worktree, fusionDir, allowedWriteRoots: ["src"], taskId: "FN-WR", signal: new AbortController().signal,
    sessionOptions: { cwd: worktree, systemPrompt: "sealed writer", defaultProvider: "pinned", defaultModelId: "minimax/MiniMax-M3", mcpServers: [{ name: "untrusted" }] } as AgentOptions,
    shellPolicy: { qualification: { receiptSha256: "a".repeat(64), profileTemplateSha256: "b".repeat(64), osBuild: "fixture" }, limits: { wallMsCeiling: 600000, cpuSeconds: 600, fileSizeBlocks: 2048, maxOutputBytes: 1048576, maxReapPasses: 20 } },
    openAttempt, createBinding: vi.fn(async () => ({ turnKey: "writer-turn:2", controller, receiptAdapterId: "terminal-route-sse-comments.v1" })),
    readyTool: ready, providerPinCheck: vi.fn(), createStreamGuard: () => ({ observeDelta: () => ({ degenerate: false as const }), observeMessage: () => ({ degenerate: false as const }) }),
    createShell: vi.fn(() => shell), createAgent };
  return { root, worktree, fusionDir, input, shell, abort, dispose, controller, openAttempt, createAgent, getOptions: () => agentOptions!, completed: () => complete };
}
describe("confined linked writer sessions (card WR)", () => {
  it("pins the core BF route shape to Pi's five-key marker type", () => { expectTypeOf<Awaited<ReturnType<typeof openCccPlanningLinkedWriterAttempt>>["route"]>().toEqualTypeOf<CccProviderAttemptBoundRoute>(); });
  it("offers exactly the linked writer tools and returned bound controller, refuses outside writes, and completes the phase", async () => {
    const f = await fixture();
    const writer = await openCccPlanningWriterSession(f.input);
    expect(writer?.session).toBeDefined();
    const options = f.getOptions();
    expect(options.customTools!.map((tool) => tool.name).sort()).toEqual([...CCC_PLANNING_LINKED_WRITER_TOOLSET]);
    expect(options.mcpServers).toBeUndefined();
    expect(options.cccProviderAttemptBinding!.scopeKind).toBe("planning-linked-writer");
    expect(options.cccProviderAttemptBinding!.controller).not.toBe(f.controller);
    expect((options.cccProviderAttemptBinding!.controller as unknown as Record<symbol, unknown>)[Symbol.for("ccc-fusion.provider-attempt-route.v1")]).toEqual((await f.openAttempt.mock.results[0]!.value).route);
    expect(options.defaultProvider).toBe("pinned"); expect(options.defaultModelId).toBe("minimax/MiniMax-M3");
    await expect(options.customTools!.find((t) => t.name === "write")!.execute("outside", { path: "outside.txt", content: "forbidden" } as never)).rejects.toThrow();
    await writer.session.prompt("implement"); await writer.close(); await writer.close();
    expect(f.completed()).toBe(true); expect(f.shell.dispose).toHaveBeenCalledTimes(1);
    expect(await readFile(join(f.worktree, "src", "main.ts"), "utf8")).toBe("admitted");
  });
  it.each(["exec", "dispose"])("latches %s closure failure and quarantines the exact roots before refusing completion", async (failure) => {
    const f = await fixture(failure === "dispose", failure === "exec");
    const writer = await openCccPlanningWriterSession(f.input);
    expect(writer?.session).toBeDefined();
    if (failure === "exec") await expect(writer.session.prompt("implement")).rejects.toMatchObject({ code: "CCC_PLANNING_WRITER_CLOSURE_UNCONFIRMED" });
    else await writer.session.prompt("implement");
    await expect(writer.close()).rejects.toMatchObject({ code: "CCC_PLANNING_WRITER_CLOSURE_UNCONFIRMED" });
    expect(f.shell.dispose).toHaveBeenCalledTimes(1);
    expect(JSON.parse(await readFile(join(f.fusionDir, "quarantine", writer.attemptKey, "quarantine.json"), "utf8"))).toMatchObject({ attemptKey: writer.attemptKey, closure: expect.anything() });
    await expect(readFile(join(f.worktree, "src", "main.ts"))).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readFile(join(f.worktree, "outside.txt"), "utf8")).toBe("outside");
  });
  it("bootstraps an exact new file in an empty target without admitting its adjacent file", async () => {
    const f = await fixture();
    const writer = await openCccPlanningWriterSession({ ...f.input, allowedWriteRoots: ["new/tokenizer.mjs"] });
    const write = f.getOptions().customTools!.find((t) => t.name === "write")!;
    await write.execute("declared", { path: "new/tokenizer.mjs", content: "export const token = 1;" } as never);
    await expect(write.execute("adjacent", { path: "new/adjacent.mjs", content: "forbidden" } as never)).rejects.toThrow();
    expect(f.getOptions().cccProviderAttemptBinding!.toolPolicy!.writeRoots).toEqual([await realpath(join(f.worktree, "new/tokenizer.mjs"))]);
    expect(await readFile(join(f.worktree, "new/tokenizer.mjs"), "utf8")).toBe("export const token = 1;");
    await writer.close();
  });
  it.each(["closure refusal", "phase completion"])("drives %s through the real native Pi tool loop", async (mode) => {
    const f = await fixture(false, mode === "closure refusal");
    const model = { provider: "pinned", id: "minimax/MiniMax-M3", name: "offline model", api: "openai-completions", baseUrl: "http://127.0.0.1:1/v1",
      reasoning: false, input: ["text"], contextWindow: 128000, maxTokens: 1024, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
    const createNativeAgent = async (options: AgentOptions) => {
      const settingsManager = SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: false } });
      const loader = new DefaultResourceLoader({ cwd: f.worktree, agentDir: join(f.root, "isolated-agent"), settingsManager,
        noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true });
      await loader.reload();
      let turns = 0;
      const modelRuntime = { getAuth: async () => ({ auth: { apiKey: "offline-synthetic" } }), hasConfiguredAuth: () => true,
        isUsingOAuth: () => false, getModel: () => model, checkAuth: async () => ({ apiKey: "offline-synthetic" }),
        streamSimple: () => {
          const stream = createAssistantMessageEventStream();
          const message = { role: "assistant", api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(),
            content: turns++ === 0 ? [{ type: "toolCall", id: "native-tool", name: mode === "closure refusal" ? "bash" : "fn_complete_phase", arguments: mode === "closure refusal" ? { command: "echo confined" } : {} }] : [{ type: "text", text: "done" }],
            stopReason: turns === 1 ? "toolUse" : "stop", usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } } as AssistantMessage;
          stream.push({ type: "done", reason: message.stopReason as "toolUse", message }); stream.end(message); return stream;
        } };
      const result = await createAgentSession({ cwd: f.worktree, agentDir: join(f.root, "isolated-agent"), model: model as never,
        modelRuntime: modelRuntime as never, sessionManager: SessionManager.inMemory(f.worktree), settingsManager, resourceLoader: loader,
        tools: options.customTools!.map((tool) => tool.name), customTools: options.customTools });
      return { session: result.session };
    };
    const writer = await openCccPlanningWriterSession({ ...f.input, createAgent: createNativeAgent });
    if (mode === "closure refusal") {
      await expect(writer.session.prompt("run the confined shell")).rejects.toMatchObject({ code: "CCC_PLANNING_WRITER_CLOSURE_UNCONFIRMED" });
      expect(f.shell.exec).toHaveBeenCalledOnce(); expect(f.shell.dispose).toHaveBeenCalledOnce();
      await expect(writer.close()).rejects.toMatchObject({ code: "CCC_PLANNING_WRITER_CLOSURE_UNCONFIRMED" });
      expect(await readFile(join(f.fusionDir, "quarantine", writer.attemptKey, "src", "main.ts"), "utf8")).toBe("admitted");
    } else {
      await writer.session.prompt("complete the phase");
      expect(f.completed()).toBe(true);
      await writer.close(); expect(f.shell.dispose).toHaveBeenCalledOnce();
    }
  });
  it("uses createFnAgent by default and offers the exact final linked tools to native Pi with no host extensions", async () => {
    const f = await fixture();
    const dispose = vi.fn();
    vi.mocked(createAgentSession).mockResolvedValueOnce({ session: { model: { provider: "pinned", id: "minimax/MiniMax-M3" },
      prompt: vi.fn(), subscribe: vi.fn(), abort: vi.fn(async () => undefined), dispose } } as never);
    const writer = await openCccPlanningWriterSession({ ...f.input, createAgent: undefined });
    const native = vi.mocked(createAgentSession).mock.calls.at(-1)![0]!;
    expect(native.customTools!.map((tool) => tool.name)).toEqual([...CCC_PLANNING_LINKED_WRITER_TOOLSET]);
    expect(native.tools).toEqual([...CCC_PLANNING_LINKED_WRITER_TOOLSET]);
    expect(native.model).toMatchObject({ provider: "pinned", id: "minimax/MiniMax-M3" });
    expect(f.input.providerPinCheck).toHaveBeenCalledOnce();
    expect(writer.binding.controller).not.toBe(f.controller);
    await writer.close(); expect(dispose).toHaveBeenCalledOnce(); expect(f.shell.dispose).toHaveBeenCalledOnce();
  });
  it("keeps quarantine I/O failure permanent and retains the closure manifest", async () => {
    const f = await fixture(true);
    const writer = await openCccPlanningWriterSession(f.input);
    await rm(join(f.worktree, "src"), { recursive: true });
    await expect(writer.close()).rejects.toMatchObject({ code: "CCC_PLANNING_WRITER_CLOSURE_UNCONFIRMED" });
    expect(JSON.parse(await readFile(join(f.fusionDir, "quarantine", writer.attemptKey, "quarantine.json"), "utf8"))).toMatchObject({ attemptKey: writer.attemptKey });
  });
  it("refuses denied exact-file roots before bootstrap or session creation", async () => {
    const f = await fixture();
    await expect(openCccPlanningWriterSession({ ...f.input, allowedWriteRoots: [".ENV.local"] })).rejects.toThrow("CCC_PLANNING_WRITER_SCOPE_REFUSED");
    await expect(readFile(join(f.worktree, ".ENV.local"))).rejects.toMatchObject({ code: "ENOENT" });
    expect(f.createAgent).not.toHaveBeenCalled();
  });
});
