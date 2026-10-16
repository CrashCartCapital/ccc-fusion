import { createHash } from "node:crypto";
import { mkdir, mkdtemp, open, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import { CCC_PLANNING_DENIED_NAMES, type openCccPlanningLinkedWriterAttempt } from "@fusion/core";
import type { CccProviderAttemptBinding, CccProviderPinCheck, CccStreamGuard } from "../agent-runtime.js";
import { CccConfinementClosureError, cccConfinedShellLastClosure, cccConfinedWriteRefusal, createCccConfinedBashOperations,
  type CccClosureRecord, type CccConfinedBashOperations, type CccConfinedShellInput } from "../ccc-confinement/confined-shell.js";
import { createCccConfinedFsOperations } from "../ccc-confinement/confined-fs-tools.js";
import { buildCccSessionToolPolicy, createCccConfinedSessionTools } from "../ccc-confinement/session-tool-policy.js";
import { withCccShellCompat } from "../ccc-confinement/shell-compat.js";
import { discoverCccToolchain } from "../ccc-confinement/toolchain-discovery.js";
import { PermanentError } from "../engine-errors.js";
import { attachCccProviderAttemptBoundRoute, createFnAgent, type AgentOptions, type AgentResult, type CccProviderAttemptBoundRoute } from "../pi.js";

type Equal<Left, Right> = (<T>() => T extends Left ? 1 : 2) extends (<T>() => T extends Right ? 1 : 2) ? true : false;
type Assert<Condition extends true> = Condition;
/** Kept in production TypeScript because ordinary package typecheck deliberately excludes test files. */
export type CccPlanningWriterRouteShapeProof = Assert<Equal<Awaited<ReturnType<typeof openCccPlanningLinkedWriterAttempt>>["route"], CccProviderAttemptBoundRoute>>;

export type CccPlanningWriterSessionInput = Readonly<{
  worktreePath: string; fusionDir: string; allowedWriteRoots: readonly string[]; taskId: string; signal?: AbortSignal;
  sessionOptions: Pick<AgentOptions, "systemPrompt" | "defaultProvider" | "defaultModelId" | "defaultThinkingLevel" | "cccCampaignPhaseToolPolicy">; readyTool: ToolDefinition;
  shellPolicy: Pick<CccConfinedShellInput, "qualification" | "limits">;
  openAttempt(toolsetDigest: string): Promise<Readonly<{ turnKey: string; route: Awaited<ReturnType<typeof openCccPlanningLinkedWriterAttempt>>["route"] }>>;
  createBinding(turnKey: string): Promise<CccProviderAttemptBinding>;
  providerPinCheck: CccProviderPinCheck; createStreamGuard(): CccStreamGuard;
  recordFirstExec?(elapsedMs: number): Promise<void>;
  createShell?: (input: CccConfinedShellInput) => CccConfinedBashOperations;
  createAgent?: (input: AgentOptions) => Promise<AgentResult>;
}>;

function inside(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel !== ".." && !rel.startsWith("../") && !isAbsolute(rel);
}

/** Only a literal root or its trailing /** subtree shorthand is admissible; never widen a wildcard to its parent. */
async function writerRoots(worktree: string, declared: readonly string[]): Promise<string[]> {
  if (!declared.length) throw new Error("CCC_PLANNING_WRITER_SCOPE_REQUIRED");
  const roots: string[] = [];
  for (const original of declared) {
    const path = original.replace(/\/\*\*\/?$/u, "");
    if (!path || /[*?[\]{}]/u.test(path) || path.split(/[\\/]/u).includes("..")) throw new Error("CCC_PLANNING_WRITER_SCOPE_REFUSED");
    const target = resolve(worktree, path);
    if (!inside(worktree, target) || target === worktree || target.split("/").includes(".git")) throw new Error("CCC_PLANNING_WRITER_SCOPE_REFUSED");
    if (cccConfinedWriteRefusal({ path: target, writeRoots: [target], deniedNames: CCC_PLANNING_DENIED_NAMES }) !== null) throw new Error("CCC_PLANNING_WRITER_SCOPE_REFUSED");
    try { await realpath(target); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      let ancestor = dirname(target);
      while (true) {
        try { if (await realpath(ancestor) !== ancestor) throw new Error("CCC_PLANNING_WRITER_SCOPE_REFUSED"); break; }
        catch (candidateError) { if ((candidateError as NodeJS.ErrnoException).code !== "ENOENT" || ancestor === worktree) throw candidateError; ancestor = dirname(ancestor); }
      }
      if (/\/\*\*\/?$/u.test(original) || original.endsWith("/")) await mkdir(target, { recursive: true, mode: 0o700 });
      else {
        if (!extname(target)) throw new Error("CCC_PLANNING_WRITER_SCOPE_REFUSED: missing literal root needs a file extension or explicit directory subtree");
        await mkdir(dirname(target), { recursive: true, mode: 0o700 });
        const handle = await open(target, "wx", 0o600); await handle.close();
      }
    }
    const actual = await realpath(target);
    if (actual !== target || !inside(worktree, actual)) throw new Error("CCC_PLANNING_WRITER_SCOPE_REFUSED");
    roots.push(actual);
  }
  return [...new Set(roots)].sort().filter((path, _index, all) => !all.some((parent) => parent !== path && inside(parent, path)));
}

/* FNXC:CccPlanningWriter 2026-10-16-09:42: WR keeps native tool traffic, exact BF route and graph retry identity. A swallowed Pi tool error still latches closure failure; only confirmed session and shell closure may return a candidate to the graph. */
export async function openCccPlanningWriterSession(input: CccPlanningWriterSessionInput) {
  input.signal?.throwIfAborted();
  const worktree = await realpath(input.worktreePath);
  const writeRoots = await writerRoots(worktree, input.allowedWriteRoots);
  const readRoots = [worktree];
  const toolchain = await discoverCccToolchain({});
  await mkdir(join(input.fusionDir, "writer-runtime"), { recursive: true, mode: 0o700 });
  const scratch = await mkdtemp(join(input.fusionDir, "writer-runtime", "attempt-"));
  let agent: AgentResult | undefined;
  let closure: CccClosureRecord | null = null;
  let closureFailed = false;
  let firstExec = true;
  let closing: Promise<void> | undefined;
  let attemptKey = createHash("sha256").update(scratch).digest("hex");
  let inner: CccConfinedBashOperations | undefined;
  const failure = () => new PermanentError("Linked writer process closure could not be confirmed; manual quarantine recovery is required", "CCC_PLANNING_WRITER_CLOSURE_UNCONFIRMED");
  const quarantine = async () => {
    const directory = join(input.fusionDir, "quarantine", attemptKey);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await writeFile(join(directory, "quarantine.json"), `${JSON.stringify({ attemptKey, closure: closure ?? { passes: 0, killed: [], persistent: [] }, timestamp: new Date().toISOString() })}\n`, { mode: 0o600, flag: "wx" });
    let incomplete = false;
    for (const root of writeRoots) {
      const destination = join(directory, relative(worktree, root));
      try { await mkdir(dirname(destination), { recursive: true, mode: 0o700 }); await rename(root, destination); }
      catch { incomplete = true; }
    }
    if (incomplete) throw failure();
  };
  const close = (): Promise<void> => {
    closing ??= (async () => {
      input.signal?.removeEventListener("abort", abort);
      let sessionError: unknown;
      try { await agent?.session.abort(); } catch (error) { sessionError = error; }
      try { await agent?.session.dispose(); } catch (error) { sessionError ??= error; }
      if (inner) {
        try { const result = await inner.dispose(); closureFailed = closureFailed || result.closure !== "confirmed"; } catch { closureFailed = true; }
        closure ??= cccConfinedShellLastClosure(inner);
      }
      if (closureFailed) {
        try { await quarantine(); } catch { throw failure(); }
        throw failure();
      }
      await rm(scratch, { recursive: true, force: true });
      if (sessionError) throw sessionError;
    })();
    return closing;
  };
  const abort = () => { void agent?.session.abort().catch(() => undefined); };
  try {
    // The shell always denies .git segments; no Git metadata directory is admitted as a file-tool writer.
    inner = (input.createShell ?? createCccConfinedBashOperations)({ profileId: "ccc-writer-shell.v1", worktreeRoot: worktree,
      gitDirs: [], writeRoots, deniedNames: CCC_PLANNING_DENIED_NAMES, deniedRoots: [], scratchRoot: scratch,
      toolchain, taskEnv: {}, ...input.shellPolicy });
    const compatible = withCccShellCompat(inner, { toolchain, scratchRoot: scratch });
    const bash: CccConfinedBashOperations = { dispose: () => compatible.dispose(), exec: async (...args) => {
      if (closureFailed || closing) throw failure();
      const started = performance.now();
      try { return await compatible.exec(...args); }
      catch (error) {
        if (error instanceof CccConfinementClosureError) { closureFailed = true; closure ??= error.record; abort(); }
        throw error;
      }
      finally { if (firstExec) { firstExec = false; await input.recordFirstExec?.(Math.ceil(performance.now() - started)); } }
    } };
    const confinedFs = createCccConfinedFsOperations({ readRoots, writeRoots, deniedNames: CCC_PLANNING_DENIED_NAMES });
    const fs = Object.freeze({ ...confinedFs, write: Object.freeze({ ...confinedFs.write, mkdir: async (directory: string) => {
      // Pi always asks mkdir(parent) before write(file). For an exact file root the controller already created
      // its parents; acknowledging that existing directory is a no-op, never parent-directory write authority.
      if (writeRoots.some((root) => root !== directory && inside(directory, root))
        && inside(worktree, directory) && await realpath(directory) === directory && (await stat(directory)).isDirectory()) return;
      await confinedFs.write.mkdir(directory);
    } }) });
    const confinement = Object.freeze({ bash, fs });
    const tools = [...createCccConfinedSessionTools({ names: ["bash", "edit", "find", "grep", "ls", "read", "write"], confinement, cwd: worktree, readRoots, deniedNames: CCC_PLANNING_DENIED_NAMES }), input.readyTool];
    const toolPolicy = buildCccSessionToolPolicy({ roleClass: "writer", linkedWriter: true, readRoots, writeRoots, tools });
    const opened = await input.openAttempt(toolPolicy.toolsetDigest);
    const bound = await input.createBinding(opened.turnKey);
    const controller = attachCccProviderAttemptBoundRoute(Object.freeze({ preDispatch: async (request) => {
      const decision = await bound.controller.preDispatch(request);
      if (!/^[A-Za-z0-9:_-]{1,256}$/u.test(decision.scope.attemptKey)) throw new Error("CCC_PLANNING_WRITER_ATTEMPT_ID_REFUSED");
      attemptKey = decision.scope.attemptKey;
      return decision;
    }, reconcile: (settlement) => bound.controller.reconcile(settlement) }), opened.route);
    const binding = Object.freeze({ ...bound, turnKey: opened.turnKey, controller, scopeKind: "planning-linked-writer" as const, toolPolicy });
    if (opened.route.transport !== "pi" || opened.route.roleClass !== "writer" || opened.route.toolsetDigest !== toolPolicy.toolsetDigest
      || opened.route.providerId !== input.sessionOptions.defaultProvider || opened.route.modelId !== input.sessionOptions.defaultModelId) throw new Error("CCC_PLANNING_WRITER_ROUTE_REFUSED");
    agent = await (input.createAgent ?? createFnAgent)({ cwd: worktree, systemPrompt: input.sessionOptions.systemPrompt, taskId: input.taskId,
      sessionPurpose: "executor", tools: "coding", customTools: tools, defaultProvider: opened.route.providerId, defaultModelId: opened.route.modelId,
      defaultThinkingLevel: input.sessionOptions.defaultThinkingLevel,
      cccCampaignPhaseToolPolicy: input.sessionOptions.cccCampaignPhaseToolPolicy,
      profile: "ccc-fusion", subscriptionReady: true, cccProviderAttemptBinding: binding, cccConfinement: confinement,
      cccStreamGuard: input.createStreamGuard(), cccProviderPinCheck: input.providerPinCheck });
    const session = agent.session;
    let disposed = false;
    const originalDispose = session.dispose.bind(session);
    session.dispose = () => { if (!disposed) { disposed = true; return originalDispose(); } };
    const checkedPrompt = async (prompt: () => Promise<void>) => {
      if (closing || closureFailed) throw failure();
      let rejected = false;
      let error: unknown;
      try { await prompt(); } catch (caught) { rejected = true; error = caught; }
      if (closureFailed) await close();
      if (rejected) throw error;
    };
    const originalPrompt = session.prompt.bind(session);
    session.prompt = (...args) => checkedPrompt(() => originalPrompt(...args));
    const promptable = session as typeof session & { promptWithFallback?: (prompt: string, options?: unknown) => Promise<void> };
    if (promptable.promptWithFallback) {
      const original = promptable.promptWithFallback.bind(session);
      promptable.promptWithFallback = (...args) => checkedPrompt(() => original(...args));
    }
    input.signal?.addEventListener("abort", abort, { once: true });
    input.signal?.throwIfAborted();
    return Object.freeze({ session, close, get attemptKey() { return attemptKey; }, binding });
  } catch (error) { await close(); throw error; }
}
