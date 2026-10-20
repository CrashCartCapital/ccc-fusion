import { createHash } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { isAbsolute, join, relative } from "node:path";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import { CccProviderAttemptLimitError, canonicalCccPrdJson, CCC_PLANNING_DENIED_NAMES, CCC_PLANNING_STAGE_KINDS, cccPlanningBindingHash, cccPlanningRole, cccPlanningSessionToolNames, cccPlanningTurnKey, type CccPlanningArtifactContent, type CccPlanningArtifactKind, type CccPlanningArtifactProducer, type CccPlanningArtifactRef, type CccPlanningArtifactStatus, type CccPlanningRouteBinding, type CccReviewVerdict } from "@fusion/core";
import type { CccProviderPinCheck, CccStreamGuard } from "../agent-runtime.js";
import { createCccConfinedBashOperations, type CccConfinedBashOperations, type CccConfinedShellInput } from "../ccc-confinement/confined-shell.js";
import { createFnAgent, promptSessionAndCheck, type AgentOptions, type AgentResult } from "../pi.js";
import type { CccPlanningArtifactPort, CccPlanningLedgerPort, CccPlanningSessionFactory } from "./ports.js";
import { createCccConfinedFsOperations } from "../ccc-confinement/confined-fs-tools.js";
import { buildCccSessionToolPolicy, createCccConfinedSessionTools } from "../ccc-confinement/session-tool-policy.js";
import { withCccShellCompat } from "../ccc-confinement/shell-compat.js";
import { discoverCccToolchain } from "../ccc-confinement/toolchain-discovery.js";
import { createCccSubmitArtifactTool } from "../ccc-confinement/submit-artifact-tool.js";
import { createCccVerdictTool } from "../ccc-confinement/verdict-tool.js";
import { CCC_FUSION_PROFILE } from "../cli-agent/ccc-subscription-policy.js";
import { createCccPlanningProviderAttemptBinding } from "./provider-binding.js";
import { createCccPlanningRepositorySnapshot } from "./repository-snapshot.js";
import { createCccPlanningPacketDirectory } from "./packet-dir.js";
import { createCccPlanningSessionProgress, type CccPlanningCompletionSet, type CccPlanningSessionSummary } from "./session-progress.js";
export type CccPlanningSessionOpen = Parameters<CccPlanningSessionFactory["open"]>[0];
export type CccPlanningSessionSubmission = Readonly<{
  kind: CccPlanningArtifactKind;
  contentSchema: string;
  content: CccPlanningArtifactContent;
  status: CccPlanningArtifactStatus;
}>;
export type CccPlanningSessionPublicationContext = Readonly<{
  open: CccPlanningSessionOpen;
  binding: CccPlanningRouteBinding;
  producer: CccPlanningArtifactProducer;
}>;
export type CccPlanningRolePublication = Readonly<{
  systemPrompt: string;
  promptDigest: string;
  promptVersion: string;
  acceptedPromptDigests?: readonly string[];
  allowedKinds: readonly CccPlanningArtifactKind[];
  completionAlternatives?: readonly CccPlanningCompletionSet[];
  contentSchemas: Readonly<Record<string, (value: unknown) => readonly string[]>>;
  requirementIds: readonly string[] | null;
  reviewedPaths: readonly string[] | null;
  publishSubmission(submission: CccPlanningSessionSubmission, context: CccPlanningSessionPublicationContext): Promise<CccPlanningArtifactRef>;
  publishVerdict(verdict: CccReviewVerdict, context: CccPlanningSessionPublicationContext): Promise<CccPlanningArtifactRef>;
  additionalTools?: (abortTurn: () => void) => readonly ToolDefinition[];
  transformTools?: (tools: readonly ToolDefinition[], abortTurn: () => void) => readonly ToolDefinition[];
}>;
export type CccPlanningSessionAttemptFact = Readonly<{
  kind: "confinement-closure-unconfirmed" | "shell-first-exec";
  runId: string;
  turnKey: string;
  elapsedMs?: number;
}> | Readonly<{ kind: "session-summary"; runId: string; turnKey: string } & CccPlanningSessionSummary>;
export type CccPlanningSessionFactoryOptions = Readonly<{
  profile: string;
  scratchRoot: string;
  ledger: Pick<CccPlanningLedgerPort, "createCccPlanningAttemptController">;
  artifacts: Pick<CccPlanningArtifactPort, "readCccPlanningArtifact">;
  resolveTarget(run: CccPlanningSessionOpen["run"]): Promise<Readonly<{
    repository: string;
    admittedBase: string;
    admittedTree: string;
    policyDigest: string;
  }>>;
  resolveProvider(open: CccPlanningSessionOpen): Promise<string>;
  resolveRole(open: CccPlanningSessionOpen): Promise<CccPlanningRolePublication>;
  createStreamGuard(): CccStreamGuard;
  providerPinCheck: CccProviderPinCheck;
  recordAttemptFact(fact: CccPlanningSessionAttemptFact): Promise<void>;
  prepareSession?: (open: CccPlanningSessionOpen, roots: Readonly<{
    repositoryRoot: string;
    packetRoot: string;
    writeRoots: readonly string[];
  }>) => Promise<void>;
  onAcknowledgedAttempt?: (open: CccPlanningSessionOpen, receipt: Readonly<{
    attemptKey: string;
    providerId: string;
    modelId: string;
    toolsetDigest: string;
  }>) => Promise<void> | void;
  preflightShell?: Pick<CccConfinedShellInput, "qualification" | "limits">;
  createAgent?: (options: AgentOptions) => Promise<AgentResult>;
  createShell?: (input: CccConfinedShellInput) => CccConfinedBashOperations;
}>;
const hash = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const SHA256 = /^[a-f0-9]{64}$/u;
export function cccPlanningSessionPromptDigest(systemPrompt: string, prompt: string): string {
  return hash(canonicalCccPrdJson({ systemPrompt, prompt }));
}
export function cccPlanningPreflightPromptDigest(digests: readonly string[]): string { return hash(canonicalCccPrdJson(digests)); }
function refuse(reason: string): never { throw new Error(`CCC_PLANNING_SESSION_REFUSED: ${reason}`); }
/* FNXC:CccPlanningSessionFactory 2026-10-16-09:07: SF binds Pi's real native controller, issued C2 tool schema, exact role packet and immutable repository snapshot. Only trusted anchor resolution selects the repository/base. J02 planning roles never receive a shell or repository writer; preflight writes are confined to disposable scratch. */
export function createCccPlanningSessionFactory(options: CccPlanningSessionFactoryOptions): CccPlanningSessionFactory {
  return Object.freeze({ open: async (input: CccPlanningSessionOpen) => {
      if (options.profile !== CCC_FUSION_PROFILE)
        refuse("CCC_FUSION_PROFILE is required");
      input.signal.throwIfAborted();
      const role = cccPlanningRole(input.roleId);
      const preflightWriter = input.roleId === "preflight-writer" && input.preflight === true && input.stageId === "preflight";
      if (role.roleClass === "writer" && !preflightWriter)
        refuse("only an explicitly admitted preflight writer may write");
      if (role.stageId !== input.stageId && input.stageId !== "repair")
        refuse("role/stage mismatch");
      if (role.phase !== input.phase)
        refuse("role/phase mismatch");
      if (input.readSnapshot.kind === "candidate" && input.stageId !== "g7" && input.stageId !== "g8")
        refuse("candidate snapshot is only for candidate reviews");
      if ((input.stageId === "g7" || input.stageId === "g8") && input.readSnapshot.kind !== "candidate")
        refuse("candidate snapshot required for candidate reviews");
      if (!isAbsolute(options.scratchRoot))
        refuse("scratch root must be absolute");
      const target = await options.resolveTarget(input.run);
      const providerId = await options.resolveProvider(input);
      if (!providerId || !SHA256.test(target.policyDigest))
        refuse("invalid provider, policy or prompt digest");
      if (preflightWriter && !options.preflightShell)
        refuse("preflight writer needs admitted confinement qualification");
      const scratchRoot = await realpath(options.scratchRoot);
      const repositoryRoot = await realpath(target.repository);
      const scratchRelative = relative(repositoryRoot, scratchRoot);
      if (scratchRelative === "" || (scratchRelative !== ".." && !scratchRelative.startsWith("../") && !isAbsolute(scratchRelative)))
        refuse("scratch must be outside the admitted repository");
      const turnKey = cccPlanningTurnKey({ projectId: input.run.projectId, runId: input.run.runId, revision: input.run.revision, stageId: input.stageId, roleId: input.roleId, lineageId: input.lineageId, nodeAttemptOrdinal: input.nodeAttemptOrdinal });
      const dir = await mkdtemp(join(scratchRoot, "ccc-planning-session-"));
      let shell: CccConfinedBashOperations | null = null;
      let agent: AgentResult | undefined;
      let closed = false;
      let closing: Promise<void> | undefined;
      let turnCount = 0;
      let activeTurn = false;
      let unsubscribe: (() => void) | undefined;
      const close = (): Promise<void> => {
        closing ??= (async () => {
          closed = true;
          input.signal.removeEventListener("abort", onAbort);
          unsubscribe?.();
          let failed = false;
          let unconfirmed = false;
          if (agent) {
            try {
              await agent.session.abort();
            }
            catch {
              failed = true;
            }
            try {
              await agent.session.dispose();
            }
            catch {
              failed = true;
            }
          }
          if (shell) {
            try {
              unconfirmed = (await shell.dispose()).closure !== "confirmed";
            }
            catch {
              unconfirmed = true;
            }
          }
          // Agent abort/dispose failure is also negative closure evidence, even without a shell.
          if (unconfirmed || failed) {
            try {
              await options.recordAttemptFact({ kind: "confinement-closure-unconfirmed", runId: input.run.runId, turnKey });
            } catch { failed = true; }
          }
          // Unconfirmed process custody retains scratch evidence. No raw prompt/error/session values are recorded.
          if (!unconfirmed && !failed)
            await rm(dir, { recursive: true, force: true });
          if (unconfirmed || failed)
            refuse(unconfirmed ? "confinement closure unconfirmed" : "session closure unconfirmed");
        })();
        return closing;
      };
      const onAbort = () => { void close().catch(() => undefined); };
      try {
        const viewRoot = join(dir, "view");
        await mkdir(viewRoot, { mode: 0o700 });
        const snapshot = await createCccPlanningRepositorySnapshot({ ...target, readSnapshot: input.readSnapshot, destination: join(viewRoot, "repository"), signal: input.signal });
        const packet = await createCccPlanningPacketDirectory({ run: input.run, roleId: input.roleId, inputs: input.inputs, destination: join(viewRoot, "packet"), artifacts: options.artifacts });
        const writeRoots: string[] = [];
        if (preflightWriter) {
          await mkdir(join(viewRoot, "scratch"));
          writeRoots.push(await realpath(join(viewRoot, "scratch")));
        }
        const readRoots = [snapshot, packet, ...writeRoots];
        await options.prepareSession?.(input, Object.freeze({ repositoryRoot: snapshot, packetRoot: packet, writeRoots: Object.freeze([...writeRoots]) }));
        const publication = await options.resolveRole(input);
        if (!SHA256.test(publication.promptDigest))
          refuse("invalid prompt digest");
        if (publication.allowedKinds.some((kind) => !CCC_PLANNING_STAGE_KINDS[input.stageId].includes(kind)))
          refuse("publication outside stage kinds");
        const promptDigests = input.preflight === true ? publication.acceptedPromptDigests : [publication.promptDigest];
        if (!promptDigests || (input.preflight === true && (promptDigests.length !== 3 || promptDigests.some((digest) => !SHA256.test(digest)) || cccPlanningPreflightPromptDigest(promptDigests) !== publication.promptDigest)))
          refuse("preflight requires three ordered admitted prompt digests");
        if (preflightWriter) {
          // X1b/X1z own defaults and sealing; SF never hand-builds a toolchain or passes task environment bypass keys.
          const toolchain = await discoverCccToolchain({});
          const runtimeRoot = join(dir, "runtime");
          await mkdir(runtimeRoot, { mode: 0o700 });
          shell = withCccShellCompat((options.createShell ?? createCccConfinedBashOperations)({ profileId: "ccc-writer-shell.v1", worktreeRoot: viewRoot,
            gitDirs: [], writeRoots, deniedNames: CCC_PLANNING_DENIED_NAMES, deniedRoots: [target.repository], scratchRoot: runtimeRoot,
            toolchain, taskEnv: {}, ...options.preflightShell! }), { toolchain, scratchRoot: runtimeRoot });
          const startedAt = performance.now();
          const warmup = await shell.exec(":", viewRoot, { timeout: options.preflightShell!.limits.wallMsCeiling / 1000, onData: () => undefined });
          if (warmup.exitCode !== 0)
            refuse("confined shell warmup failed");
          await options.recordAttemptFact({ kind: "shell-first-exec", runId: input.run.runId, turnKey, elapsedMs: Math.ceil(performance.now() - startedAt) });
        }
        const confinement = Object.freeze({ bash: shell, fs: createCccConfinedFsOperations({ readRoots, writeRoots, deniedNames: CCC_PLANNING_DENIED_NAMES }) });
        let producer: CccPlanningArtifactProducer | null = null;
        const submitted: CccPlanningArtifactRef[] = [];
        let verdict: CccReviewVerdict | null = null;
        const abortTurn = () => { void agent?.session.abort(); };
        const names = cccPlanningSessionToolNames({ roleClass: role.roleClass, scopeKind: "planning", probe: input.preflight === true });
        const progress = createCccPlanningSessionProgress({ toolNames: names, allowedKinds: publication.allowedKinds,
          completionAlternatives: publication.completionAlternatives, stop: abortTurn });
        const context = (): CccPlanningSessionPublicationContext => {
          if (closed || producer === null)
            refuse("publication requires an acknowledged terminal receipt");
          return Object.freeze({ open: input, binding, producer });
        };
        const custom: ToolDefinition[] = [];
        if (role.roleClass === "author" || role.roleClass === "researcher")
          custom.push(createCccSubmitArtifactTool({
            allowedKinds: publication.allowedKinds, contentSchemas: publication.contentSchemas,
            onSubmit: async (submission) => { const ref = await publication.publishSubmission(submission, context()); submitted.push(ref);
              if (!input.preflight) progress.artifact(submission.kind, ref.artifactKey, submission.status); return ref; },
          }));
        if (role.roleClass === "critic")
          custom.push(createCccVerdictTool({ requirementIds: publication.requirementIds, artifactKeys: input.inputs.map((ref) => ref.artifactKey), reviewedPaths: publication.reviewedPaths,
            onVerdict: async (value) => { const ref = await publication.publishVerdict(value, context()); submitted.push(ref); verdict = value;
              if (!input.preflight) progress.verdict(); return ref; },
          }));
        custom.push(...(publication.additionalTools?.(abortTurn) ?? []));
        const confinedNames = names.filter((name) => ["bash", "edit", "find", "grep", "ls", "read", "write"].includes(name));
        const baseTools = [...createCccConfinedSessionTools({ names: confinedNames, confinement, cwd: viewRoot, readRoots, deniedNames: CCC_PLANNING_DENIED_NAMES }), ...custom];
        const tools = [...(publication.transformTools?.(baseTools, abortTurn) ?? baseTools)].map((tool): ToolDefinition => ({ ...tool,
          execute: async (...args) => {
            if (!input.preflight && progress.completed) return { content: [{ type: "text", text: "Role output already recorded." }], details: undefined, terminate: true };
            const result = await tool.execute(...args);
            return !input.preflight && progress.completed ? { ...result, terminate: true } : result;
          },
        }));
        const toolPolicy = buildCccSessionToolPolicy({ roleClass: role.roleClass, probe: input.preflight === true, readRoots, writeRoots, tools });
        const fields: Omit<CccPlanningRouteBinding, "bindingHash"> = { kind: "ccc-planning-route.v1", projectId: input.run.projectId, runId: input.run.runId, runRevision: input.run.revision,
          taskId: input.run.planningTaskId, stageId: input.stageId, roleId: input.roleId, roleClass: role.roleClass, lineageId: input.lineageId, nodeAttemptOrdinal: input.nodeAttemptOrdinal, phase: input.phase,
          providerId, modelId: role.modelId, transport: "pi", receiptAdapterId: "terminal-route-sse-comments.v1", toolsetDigest: toolPolicy.toolsetDigest, promptDigest: publication.promptDigest,
          policyDigest: target.policyDigest, grantDigest: input.run.grantDigest };
        const binding: CccPlanningRouteBinding = Object.freeze({ ...fields, bindingHash: cccPlanningBindingHash(fields) });
        let dispatchLimit: CccProviderAttemptLimitError | undefined;
        const completionStop = new Error("CCC_PLANNING_ROLE_OUTPUT_RECORDED");
        let completionRefusedDispatch = false;
        const nativeController = options.ledger.createCccPlanningAttemptController({ binding, turnKey, fence: input.fence, preflight: input.preflight === true });
        const attemptBinding = createCccPlanningProviderAttemptBinding({ binding, turnKey, toolPolicy, controller: {
            preDispatch: async (request) => {
              // A mixed tool batch may contain earlier nonterminal reads. Refuse its follow-up before reservation, even if Pi continues after abort.
              if (!input.preflight && progress.completed) { completionRefusedDispatch = true; throw completionStop; }
              producer = null;
              try { const permit = await nativeController.preDispatch(request); progress.reserved(); return permit; }
              catch (error) { if (error instanceof CccProviderAttemptLimitError) dispatchLimit = error; throw error; }
            },
            reconcile: async (settlement) => {
              const acknowledged = await nativeController.reconcile(settlement);
              const terminal = acknowledged.terminal;
              const actual = terminal?.kind === "reconciled" ? terminal.effectiveRoute : undefined;
              if (settlement.outcome === "committed" && acknowledged.state === "committed" && terminal?.kind === "reconciled" && terminal.state === "committed"
                && terminal.evidenceDigest === settlement.evidenceDigest && terminal.observerId === settlement.observerId && acknowledged.attemptKey === settlement.attemptKey
                && acknowledged.controllerToken === settlement.controllerToken && acknowledged.turnKey === turnKey && acknowledged.dispatchKey === settlement.dispatchKey
                && acknowledged.binding.bindingHash === binding.bindingHash && canonicalCccPrdJson(actual) === canonicalCccPrdJson(settlement.effectiveRoute)
                && actual?.omniRoute?.final.provider === role.modelId.split("/")[0] && actual.omniRoute.final.model === role.modelId.slice(role.modelId.indexOf("/") + 1)
                && actual?.effectiveProvider === providerId && actual.effectiveModel === role.modelId && actual.omniRoute?.final) {
                const observedProducer: CccPlanningArtifactProducer = Object.freeze({ kind: "model", roleId: input.roleId, instanceId: turnKey, attemptRef: acknowledged.attemptKey,
                  requestedModel: role.modelId, resolvedModel: actual.effectiveModel, routeReceiptDigest: hash(canonicalCccPrdJson(actual.omniRoute)) });
                producer = null;
                await options.onAcknowledgedAttempt?.(input, { attemptKey: acknowledged.attemptKey, providerId: actual.omniRoute.final.provider, modelId: actual.omniRoute.final.model, toolsetDigest: binding.toolsetDigest });
                producer = observedProducer;
              }
              else
                producer = null;
              return acknowledged;
            },
          } });
        input.signal.throwIfAborted();
        agent = await (options.createAgent ?? createFnAgent)({ cwd: viewRoot, systemPrompt: publication.systemPrompt, tools: "readonly", customTools: tools,
          profile: CCC_FUSION_PROFILE, subscriptionReady: true, defaultProvider: providerId, defaultModelId: role.modelId, taskId: input.run.planningTaskId,
          cccProviderAttemptBinding: attemptBinding, cccConfinement: confinement, cccStreamGuard: options.createStreamGuard(), cccProviderPinCheck: options.providerPinCheck });
        unsubscribe = agent.session.subscribe((event) => progress.observe(event));
        input.signal.addEventListener("abort", onAbort, { once: true });
        if (input.signal.aborted) {
          await close();
          input.signal.throwIfAborted();
        }
        return Object.freeze({ binding, dispose: close, run: async (prompt: string) => {
            let successful = false;
            try {
              if (closed || activeTurn || turnCount >= promptDigests.length)
                refuse("session already started or closed");
              activeTurn = true;
              input.signal.throwIfAborted();
              if (cccPlanningSessionPromptDigest(publication.systemPrompt, prompt) !== promptDigests[turnCount])
                refuse("prompt digest mismatch");
              turnCount += 1;
              try { await promptSessionAndCheck(agent!.session, prompt); }
              catch (error) {
                input.signal.throwIfAborted();
                if (dispatchLimit) throw dispatchLimit;
                if (error !== completionStop && !(completionRefusedDispatch && error instanceof Error && error.message === completionStop.message)) throw error;
              }
              input.signal.throwIfAborted();
              if (dispatchLimit) throw dispatchLimit;
              successful = true;
              return Object.freeze({ submitted: Object.freeze([...submitted]), verdict });
            }
            finally {
              activeTurn = false;
              try {
                if (input.preflight !== true) await options.recordAttemptFact({ kind: "session-summary", runId: input.run.runId, turnKey, ...progress.summary() });
              } finally {
                if (!successful || input.preflight !== true) await close();
              }
            }
          } });
      }
      catch (error) {
        await close();
        throw error;
      }
    } });
}
