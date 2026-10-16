/**
 * Shared pi SDK setup for fn engine agents.
 *
 * Uses Fusion auth for writes and legacy pi auth as a read-only fallback.
 * Provides factory functions for creating triage and executor agent sessions.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { exec, execFile } from "node:child_process";
import { promisify } from "node:util";
import { createRequire } from "node:module";
import { basename, dirname, join, relative, isAbsolute, resolve } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { lazyStream } from "@earendil-works/pi-ai/api/lazy";

const execAsync = promisify(exec);
import {
  createAgentSession,
  createBashTool,
  createCodingTools,
  createEditTool,
  createExtensionRuntime,
  createFindTool,
  createGrepTool,
  createLsTool,
  createReadOnlyTools,
  createReadTool,
  createWriteTool,
  DefaultResourceLoader,
  DefaultPackageManager,
  discoverAndLoadExtensions,
  ModelRegistry,
  ModelRuntime,
  SessionManager,
  SettingsManager,
  type AgentSession,
  type ResourceLoader,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import {
  customProviderRegistryKey,
  getEnabledPiExtensionPaths,
  canonicalCccPrdJson,
  cccPlanningSessionToolNames,
  CCC_PLANNING_AUDIT_STRING_MAX,
  CCC_PLANNING_DENIED_NAMES,
  compareCccPrdCodeUnits,
  getFusionAgentDir,
  getLegacyPiAgentDir,
  getProjectRootFromWorktree,
  reconcileClaudeCliPaths,
  reconcileDroidCliPaths,
  mergeBuiltInGrokProviderModels,
  mergeBuiltInZaiProviderModels,
  mergeSupplementalAnthropicModels,
  mergeSupplementalOpenAiCodexModels,
  registerBuiltInGrokProvider,
  registerBuiltInZaiProvider,
  resolvePiExtensionProjectRoot,
  prepareCccEffectReceipt,
  reserveCccEffectReceipt,
} from "@fusion/core";
import type {
  AgentPermissionPolicyActionCategory,
  CccCampaignProviderControllerDecision,
  CccCampaignProviderDispatchInput,
  PermanentAgentActionCategory,
  PermanentAgentGatingContext,
  ResolvedMcpServerDefinition,
  CccEffectReceiptStore,
  CccProviderAttemptScope,
  CccProviderAttemptSettlementInput,
} from "@fusion/core";
import {
  resolveSessionSkills,
  createSkillsOverrideFromSelection,
  type SkillSelectionContext,
} from "./skill-resolver.js";
import type { CccProviderAttemptBinding } from "./agent-runtime.js";
import { isContextLimitError } from "./context-limit-detector.js";
import { applyClaudeAcpEnable } from "./claude-acp-enable.js";
import {
  cccCampaignUnsafeBashProcessReason,
  cccCampaignVisibleBashTraversalRoots,
  cccCampaignVisibleBashWriteTargets,
  isCccCampaignDiscoveryToolCall,
  isCccCampaignExplicitMutationToolCall,
  isCccCampaignPotentialMutationToolCall,
} from "./ccc-campaign-tool-phase.js";
export { isCccCampaignDiscoveryToolCall } from "./ccc-campaign-tool-phase.js";
import { createFusionAuthStorage, createFusionModelRegistry } from "./auth-storage.js";
import { refreshFusionModelRegistry } from "./model-registry-refresh.js";
import { piLog, extensionsLog } from "./logger.js";
import { readCustomProviders } from "./custom-providers.js";
import { buildCustomProviderModels, resolveCustomProviderApiKey } from "./custom-provider-registry.js";
import {
  buildGateRejection,
  evaluateAgentActionGate,
  resolveGateOutcome,
  type AgentActionGateContext,
} from "./agent-action-gate.js";
import { resolvePermanentAgentToolDecision } from "./permanent-agent-gating.js";
import { decodeCccCampaignPermanentSessionError } from "./ccc-campaign-runtime-errors.js";
import type { SystemPromptLayers } from "./prompt-layers.js";
import type {
  CccEffectReceiptBinder,
  CccEffectReceiptBinding,
  CccExecutionToolAuthority,
} from "./agent-runtime.js";
import { READONLY_ALLOWLIST, filterCustomToolsForReadonly, isReadonlyAllowed } from "./workflow-step-tool-policy.js";
import { createStreamingDeltaNormalizer } from "./streaming-delta.js";
import { isModelAuthTierIncompatibilityError, isProviderModelNotFoundError, isUnsupportedMessageRoleError } from "./transient-error-detector.js";
import { logMcpForwardingSkipped, runtimeSupportsMcp } from "./mcp-runtime-support.js";
import {
  buildMcpCapabilityPrompt,
  connectMcpSessionTools,
  type McpClientFactory,
  type McpSessionToolset,
} from "./mcp-session-tools.js";
import type { ApprovedMcpDiscoveryTool } from "./fusion-code-core-mcp-policy.js";
import { assertCccFusionSubscriptionReady, CCC_FUSION_PROFILE } from "./cli-agent/ccc-subscription-policy.js";
import { validateCccLoopbackHttpUrl } from "./ccc-loopback-policy.js";
import {
  CCC_TERMINAL_ROUTE_RECEIPT_API,
  streamCccTerminalRouteReceipt,
} from "./ccc-route-receipt-adapter.js";
import { assertCccPolicySessionFinalTools, resolveCccPolicySessionTools } from "./ccc-confinement/session-tool-policy.js";
import { createCccSealedModelRegistry } from "./ccc-planning/sealed-model-runtime.js";

/**
 * A receipt is durable after its flush, but two concurrently-created agent
 * sessions can reach the pre-commit read together. Claims are deliberately
 * scoped to the shared durable store so they span wrappers/controllers while
 * remaining local to that runtime's receipt ledger.
 */
const cccEffectReceiptInFlightClaims = new WeakMap<object, Map<string, Promise<unknown>>>();
export { isModelAuthTierIncompatibilityError } from "./transient-error-detector.js";

function canonicalCccToolSchemaJson(value: unknown, seen = new Set<object>()): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("CCC tool schema must be JSON-serializable");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map((entry) => canonicalCccToolSchemaJson(entry, seen)).join(",")}]`;
  if (typeof value === "object") {
    if (seen.has(value)) throw new Error("CCC tool schema must not be circular");
    seen.add(value);
    const serialized = `{${Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalCccToolSchemaJson(entry, seen)}`)
      .join(",")}}`;
    seen.delete(value);
    return serialized;
  }
  throw new Error("CCC tool schema must be JSON-serializable");
}

const RTK_ACCEPTED_REWRITE_EXIT_CODES = new Set([0, 3]);
const RTK_EXPECTED_PASSTHROUGH_EXIT_CODES = new Set([1, 2]);
const RTK_EXPECTED_FAIL_OPEN_ERROR_CODES = new Set(["ABORT_ERR", "ENOENT", "ETIMEDOUT"]);
const RTK_REWRITE_MAX_BUFFER_BYTES = 64 * 1024;

export type RtkRewriteMode = "off" | "rewrite";

export interface RtkRewriteOptions {
  mode?: RtkRewriteMode;
  timeoutMs?: number;
}

function normalizeRtkRewriteOptions(options?: RtkRewriteOptions): Required<RtkRewriteOptions> {
  const modeEnv = process.env.FUSION_RTK_REWRITE?.toLowerCase();
  const envMode: RtkRewriteMode = modeEnv === "1" || modeEnv === "true" || modeEnv === "rewrite" ? "rewrite" : "off";
  const envTimeoutMs = Number.parseInt(process.env.FUSION_RTK_REWRITE_TIMEOUT_MS ?? "2000", 10);
  const requestedTimeoutMs = options?.timeoutMs ?? envTimeoutMs;
  return {
    mode: options?.mode ?? envMode,
    timeoutMs: Number.isFinite(requestedTimeoutMs) && requestedTimeoutMs > 0 ? requestedTimeoutMs : 2000,
  };
}

function resolveRtkRewriteOptions(): Required<RtkRewriteOptions> {
  return normalizeRtkRewriteOptions();
}

function getRtkErrorCode(error: Error | null): number | string | null {
  if (!error) return 0;
  const rawCode = (error as unknown as { code?: unknown }).code;
  if (typeof rawCode === "number" || typeof rawCode === "string") return rawCode;
  return null;
}

function shouldWarnForRtkFailure(code: number | string | null): boolean {
  if (typeof code === "number") return !RTK_EXPECTED_PASSTHROUGH_EXIT_CODES.has(code);
  if (typeof code === "string") return !RTK_EXPECTED_FAIL_OPEN_ERROR_CODES.has(code);
  return true;
}

function rewriteCommandWithRtk(
  command: string,
  options: Required<RtkRewriteOptions>,
  signal?: AbortSignal,
): Promise<string | null> {
  if (signal?.aborted) {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    execFile(
      "rtk",
      ["rewrite", command],
      {
        timeout: options.timeoutMs,
        maxBuffer: RTK_REWRITE_MAX_BUFFER_BYTES,
        signal,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        const code = getRtkErrorCode(error);

        if (typeof code !== "number" || !RTK_ACCEPTED_REWRITE_EXIT_CODES.has(code)) {
          if (shouldWarnForRtkFailure(code)) {
            const reason = stderr?.toString().trim() || (error instanceof Error ? error.message : `exit ${String(code)}`);
            piLog.warn(`[pi] rtk rewrite failed open: ${reason}`);
          }
          resolve(null);
          return;
        }

        const rewritten = stdout.toString().trim();
        resolve(rewritten && rewritten !== command ? rewritten : null);
      },
    );
  });
}

export interface AgentResult {
  session: AgentSession;
  /** Path to the persisted session file (undefined for in-memory sessions). */
  sessionFile?: string;
}

/**
 * Process-global list of extension paths to inject into every createFnAgent
 * session. Set once at startup by the host (cli's dashboard/daemon/serve)
 * before any sessions are created. The paths are passed to pi's
 * `DefaultResourceLoader` as `additionalExtensionPaths` so the cli's own
 * `@runfusion/fusion` extension (registering `fn_*` tools) is loaded inside
 * every agent session — including chat sessions that pass no `customTools`.
 */
let hostExtensionPaths: string[] = [];

export function setHostExtensionPaths(paths: readonly string[]): void {
  hostExtensionPaths = [...paths];
}

export function getHostExtensionPaths(): readonly string[] {
  return hostExtensionPaths;
}

export interface PromptableSession extends AgentSession {
  promptWithFallback: (prompt: string, options?: unknown) => Promise<void>;
}

interface SessionManagerLike {
  fileEntries?: Array<{ type?: string; message?: Record<string, unknown> }>;
  appendMessage?: (message: Record<string, unknown>) => void;
  _rewriteFile?: () => void;
}

interface ToolHookPayload {
  toolCall: unknown;
  args: unknown;
  result: { content?: unknown; details?: unknown };
  isError: boolean;
}

interface ToolHookResult {
  content?: unknown;
  details?: unknown;
  isError?: boolean;
}

type AgentToolHookSession = AgentSession & {
  agent?: {
    afterToolCall?: (payload: ToolHookPayload) => Promise<ToolHookResult | undefined>;
    state?: {
      messages?: Array<Record<string, unknown>>;
    };
  };
  __fusionToolResultGuardInstalled?: boolean;
  __fusionMessageContentGuardInstalled?: boolean;
};
const FN_MEMORY_APPEND_TOOL_NAME = "fn_memory_append";
const FUSION_SHUTDOWN_WRAP_FLAG = "__fusionSessionShutdownDisposeWrapped";

type SessionShutdownEventShape = { type: "session_shutdown"; reason: "quit" | "reload" };
type ExtensionRunnerShutdownEmitter = {
  hasHandlers: (event: "session_shutdown") => boolean;
  emit: (event: SessionShutdownEventShape) => Promise<unknown>;
};

async function emitSessionShutdownEvent(
  extensionRunner: ExtensionRunnerShutdownEmitter,
  event: SessionShutdownEventShape,
): Promise<boolean> {
  if (!extensionRunner.hasHandlers("session_shutdown")) {
    return false;
  }
  await extensionRunner.emit(event);
  return true;
}

/**
 * Fusion creates raw pi `AgentSession` objects and many engine call sites
 * invoke `session.dispose()` directly. Wrap dispose so we mirror
 * `AgentSessionRuntime.dispose()` behavior and emit `session_shutdown` first.
 */
function wrapSessionDisposeWithShutdown(session: AgentSession): void {
  const mutableSession = session as AgentSession & Record<string, unknown>;
  if (mutableSession[FUSION_SHUTDOWN_WRAP_FLAG]) {
    return;
  }
  mutableSession[FUSION_SHUTDOWN_WRAP_FLAG] = true;

  const originalDispose =
    typeof session.dispose === "function"
      ? session.dispose.bind(session)
      : () => undefined;
  let disposeStarted = false;
  const wrappedDispose = async (): Promise<void> => {
    if (disposeStarted) {
      return;
    }
    disposeStarted = true;

    const extensionRunner = (session as { extensionRunner?: unknown }).extensionRunner;
    if (
      extensionRunner &&
      typeof (extensionRunner as ExtensionRunnerShutdownEmitter).hasHandlers === "function" &&
      typeof (extensionRunner as ExtensionRunnerShutdownEmitter).emit === "function"
    ) {
      try {
        await emitSessionShutdownEvent(extensionRunner as ExtensionRunnerShutdownEmitter, {
          type: "session_shutdown",
          reason: "quit",
        });
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        piLog.warn(`Failed to emit session_shutdown during dispose: ${message}`);
      }
    }

    try {
      await Promise.resolve(originalDispose());
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      piLog.warn(`Session dispose failed after session_shutdown emit: ${message}`);
      throw error;
    }
  };

  (mutableSession as unknown as { dispose: () => void }).dispose = wrappedDispose as unknown as () => void;
}

export function _wrapSessionDisposeForTest(session: AgentSession): void {
  wrapSessionDisposeWithShutdown(session);
}

function getSessionStateError(session: AgentSession): string {
  const state = (session as any).state;
  const error = state?.errorMessage ?? state?.error;
  return typeof error === "string" ? error : "";
}

function clearSessionStateError(session: AgentSession): void {
  const state = (session as any).state;
  if (!state || typeof state !== "object") {
    return;
  }

  // pi-coding-agent 0.70+ exposes `errorMessage` as readonly — writes are
  // silently ignored. Pre-0.70 used mutable `state.error`. Best-effort clear
  // both so transcripts carry forward to the next prompt cleanly.
  for (const key of ["errorMessage", "error"]) {
    if (key in state) {
      try {
        state[key] = undefined;
      } catch {
        // readonly — no-op
      }
    }
  }
}

const CCC_EXPECTED_RESPONSE_MODEL = "__fusionCccExpectedResponseModel";
const cccProviderAttemptSessions = new WeakSet<object>();

type CccOmniRouteObservation = Readonly<{
  provider: string;
  model: string;
}>;

type CccOmniRouteReceipt = Readonly<{
  initial?: CccOmniRouteObservation;
  final: CccOmniRouteObservation;
}>;

type CccOmniRouteExpectation = Readonly<{
  requested: CccOmniRouteObservation;
  terminalRouteMembers?: readonly CccOmniRouteObservation[];
}>;

type CccOmniRouteState = {
  initial?: CccOmniRouteObservation;
};

function splitCccProviderQualifiedModel(modelId: unknown): CccOmniRouteObservation | undefined {
  if (typeof modelId !== "string") return undefined;
  const separator = modelId.indexOf("/");
  if (separator <= 0 || separator === modelId.length - 1 || modelId.indexOf("/", separator + 1) !== -1) {
    return undefined;
  }
  if (modelId !== modelId.trim()) return undefined;
  const provider = modelId.slice(0, separator);
  const model = modelId.slice(separator + 1);
  if (provider !== provider.trim() || model !== model.trim()) return undefined;
  return {
    provider,
    model,
  };
}

function requireCccTerminalRouteRequestedIdentity(
  receiptAdapterId: CccProviderAttemptBinding["receiptAdapterId"],
  modelId: unknown,
  terminalRouteMembers: CccProviderAttemptBinding["terminalRouteMembers"],
): CccOmniRouteExpectation | undefined {
  if (receiptAdapterId === undefined) {
    if (terminalRouteMembers !== undefined) {
      throw new Error("ccc-fusion terminalRouteMembers requires a terminal route receipt adapter");
    }
    return undefined;
  }
  const requested = splitCccProviderQualifiedModel(modelId);
  if (!requested) {
    throw new Error(
      `ccc-fusion terminal route receipt adapter requires a provider-qualified requested model: ${String(modelId)}`,
    );
  }
  const comboRequest = requested.provider === "combo";
  if (comboRequest && terminalRouteMembers === undefined) {
    throw new Error("ccc-fusion combo request requires terminalRouteMembers");
  }
  if (!comboRequest && terminalRouteMembers !== undefined) {
    throw new Error("ccc-fusion terminalRouteMembers is permitted only for a combo request");
  }
  return {
    requested,
    ...(terminalRouteMembers ? { terminalRouteMembers } : {}),
  };
}

function readCccOmniRouteFinal(result: unknown): CccOmniRouteObservation | undefined {
  if (!result || typeof result !== "object" || Array.isArray(result)) return undefined;
  const receipt = (result as Record<string, unknown>).omniRoute;
  if (!receipt || typeof receipt !== "object" || Array.isArray(receipt)) return undefined;
  const provider = (receipt as Record<string, unknown>).provider;
  const model = (receipt as Record<string, unknown>).model;
  if (typeof provider !== "string" || provider.length === 0 || typeof model !== "string" || model.length === 0) {
    return undefined;
  }
  return { provider, model };
}

function requireCccOmniRouteReceipt(
  expectation: CccOmniRouteExpectation,
  state: CccOmniRouteState | undefined,
  result: unknown,
): CccOmniRouteReceipt {
  const { requested, terminalRouteMembers } = expectation;
  /*
   * The initial HTTP receipt is corroborating evidence, not the proof. When
   * OmniRoute has to wait on a real upstream it flushes an
   * `: omniroute-keepalive` SSE comment to hold the stream open, which commits
   * the response headers before it has chosen a provider; the route identity
   * then arrives only as trailing SSE comments. Requiring the header receipt
   * therefore refused exactly the uncached calls that did reach a model, while
   * cache hits (which already know the answer) passed. The terminal receipt
   * below stays mandatory and still carries the anti-substitution guarantee.
   */
  const initial = state?.initial;
  const final = readCccOmniRouteFinal(result);
  if (!final) {
    throw new Error("ccc-fusion OmniRoute terminal SSE route receipt missing");
  }
  if (initial && (initial.provider !== final.provider || initial.model !== final.model)) {
    throw new Error(
      `ccc-fusion OmniRoute initial/final route mismatch: initial ${initial.provider}/${initial.model}, `
      + `final ${final.provider}/${final.model}`,
    );
  }
  if (terminalRouteMembers) {
    const admitted = terminalRouteMembers.some(
      (member) => member.provider === final.provider && member.model === final.model,
    );
    if (!admitted) {
      throw new Error(
        `ccc-fusion OmniRoute final route is not an admitted terminal member: ${final.provider}/${final.model}`,
      );
    }
  } else {
    if (initial && (initial.provider !== requested.provider || initial.model !== requested.model)) {
      throw new Error(
        `ccc-fusion OmniRoute initial route mismatch: requested ${requested.provider}/${requested.model}, `
        + `initial ${initial.provider}/${initial.model}`,
      );
    }
    if (final.provider !== requested.provider || final.model !== requested.model) {
      throw new Error(
        `ccc-fusion OmniRoute final route mismatch: requested ${requested.provider}/${requested.model}, `
        + `final ${final.provider}/${final.model}`,
      );
    }
  }
  return initial ? { initial, final } : { final };
}

/** Test seam for the string-only Pi failure boundary. Production marks only
 * sessions created from a validated provider-attempt binding below. */
export function _markCccProviderAttemptSessionForTest(session: AgentSession): void {
  cccProviderAttemptSessions.add(session as unknown as object);
}

/**
 * An owned CCC transport is not considered closed when AbortController merely
 * fires. The provider stream must first reach its terminal result and one full
 * close-callback turn must run before executor ownership can be released.
 */
export const CCC_AWAIT_OWNED_TRANSPORT_CLOSURE = Symbol("cccAwaitOwnedTransportClosure");

type CccTransportClosureSession = AgentSession & {
  [CCC_AWAIT_OWNED_TRANSPORT_CLOSURE]?: () => Promise<void>;
};

function awaitNodeTransportCloseCallbacks(): Promise<void> {
  const crossCloseCallbackPhase = () => new Promise<void>((resolve) => {
    // Resolve from the next timers phase, after the current check phase has
    // yielded through Node's close-callback phase.
    setImmediate(() => setTimeout(resolve, 0));
  });

  // The first cycle lets abort I/O enqueue transport teardown; the second
  // crosses the close-callback phase that observes it. This is a phase barrier,
  // not a claim that we own the provider's raw socket handle.
  return crossCloseCallbackPhase().then(() => crossCloseCallbackPhase());
}

type CccResponseIdentitySession = AgentSession & {
  [CCC_EXPECTED_RESPONSE_MODEL]?: {
    provider: string;
    modelId: string;
    omniRoute?: boolean;
    terminalRouteMembers?: readonly CccOmniRouteObservation[];
  };
};

class CccCustomProviderEgressPolicyViolationError extends Error {
  readonly code = "CCC_CUSTOM_PROVIDER_EGRESS_POLICY_VIOLATION";

  constructor(
    public readonly selection: "primary" | "fallback",
    public readonly providerKey: string,
    reason: string,
  ) {
    super(`ccc-fusion ${selection} provider ${providerKey} is outside the admitted transport set: ${reason}`);
    this.name = "CccCustomProviderEgressPolicyViolationError";
  }
}

/*
FNXC:CCCEgressAllowlist 2026-08-01-19:05:
The ccc-fusion profile admits exactly two transport shapes, and this set is the
record of the second one. A configured custom provider is admitted only when its
base URL matches the loopback policy (CF-DIV-002). A provider key listed here is
admitted with no URL check because it names a child-process CLI bridge that has
no HTTP base URL to validate: it reuses the operator's already-authenticated
session, and CF-DIV-001's env-key stripping is what contains it instead.

`pi-claude-cli` is the vendored Claude Code CLI bridge. provider-auth.ts
classifies it as a CLI provider (excluded from the API-key catalog because it
has no key to store), and the ProviderAuth note below in this file separates it
from pi-ai's built-in `anthropic` provider precisely on this axis: `anthropic`
speaks HTTP to a remote `/v1` whether authenticated by OAuth or by raw key,
while `pi-claude-cli/<model>` runs the vendored CLI as a child process.

`droid-cli` has the same structural shape but no ccc-fusion call site or
admitted campaign route anywhere in the repo, so it stays out. This is an
admission record, not a capability list -- add a member only with evidence that
ccc-fusion actually routes through it.

Every other provider key fails closed, including built-in cloud HTTP routes such
as `anthropic`, `openai`, and `openrouter`. Before this set existed, a key that
resolved to no configured custom provider was silently skipped, so any built-in
cloud route bypassed the loopback boundary entirely.
*/
export const CCC_ADMITTED_NON_HTTP_TRANSPORTS: ReadonlySet<string> = new Set([
  "pi-claude-cli",
]);

/*
FNXC:CCCCampaignFallback 2026-08-01-17:10:
The ccc-fusion profile pins one admitted provider/model route per session, and a
campaign turn seals that route into a provider attempt binding. A
settings-derived fallback is a different wire identity, so the pi seam refuses
the swap rather than re-pinning the expected-identity marker onto it. The
refusal carries the sealed turn key so an operator can tie it back to the
attempt; the underlying provider failure stays in the message and in `cause` so
downstream failure classification is unchanged.
*/
class CccFallbackRefusedError extends Error {
  readonly code = "CCC_FALLBACK_REFUSED";

  constructor(
    readonly triggerPoint: "session-creation" | "prompt-time",
    readonly sealedRoute: string,
    readonly refusedFallback: string,
    readonly turnKey: string | undefined,
    underlying: unknown,
  ) {
    const reason = underlying instanceof Error ? underlying.message : String(underlying);
    super(
      `ccc-fusion refused the ${triggerPoint} model fallback`
      + (turnKey ? ` for provider attempt turn ${turnKey}` : "")
      + `: sealed route ${sealedRoute} failed and ${refusedFallback} is outside the admitted route: ${reason}`,
      { cause: underlying },
    );
    this.name = "CccFallbackRefusedError";
  }
}

function assertCccCustomProviderEgress(
  options: AgentOptions,
  providers: ReturnType<typeof readCustomProviders>,
): void {
  if (options.profile !== CCC_FUSION_PROFILE) return;
  const selections = [
    ["primary", options.defaultProvider],
    ["fallback", options.fallbackProvider],
  ] as const;
  for (const [selection, providerKey] of selections) {
    if (!providerKey) continue;
    if (CCC_ADMITTED_NON_HTTP_TRANSPORTS.has(providerKey)) continue;
    const provider = providers.find(
      (candidate) => customProviderRegistryKey(candidate, providers) === providerKey,
    );
    if (!provider) {
      throw new CccCustomProviderEgressPolicyViolationError(
        selection,
        providerKey,
        "provider resolves to no configured custom provider and is not an admitted non-HTTP transport",
      );
    }
    const validation = validateCccLoopbackHttpUrl(provider.baseUrl);
    if (!validation.ok) {
      throw new CccCustomProviderEgressPolicyViolationError(selection, providerKey, validation.reason);
    }
  }
}

function assertCccResponseModelIdentity(session: AgentSession): void {
  const expected = (session as CccResponseIdentitySession)[CCC_EXPECTED_RESPONSE_MODEL];
  if (!expected) return;
  const messages = (session as { messages?: unknown }).messages;
  const assistant = Array.isArray(messages) ? [...messages].reverse().find(
    (message): message is Record<string, unknown> =>
      Boolean(message) && typeof message === "object" && (message as Record<string, unknown>).role === "assistant",
  ) : undefined;
  if (expected.omniRoute) {
    const requested = splitCccProviderQualifiedModel(expected.modelId);
    if (!requested) {
      throw new Error(`ccc-fusion OmniRoute terminal route receipt missing: configured ${expected.provider}/${expected.modelId}`);
    }
    requireCccOmniRouteReceipt({
      requested,
      ...(expected.terminalRouteMembers
        ? { terminalRouteMembers: expected.terminalRouteMembers }
        : {}),
    }, undefined, assistant);
    return;
  }
  const responseModel = assistant?.responseModel;
  if (typeof responseModel !== "string" || responseModel.trim().length === 0) {
    throw new Error(
      `ccc-fusion response model identity missing: configured ${expected.provider}/${expected.modelId}`,
    );
  }
  if (responseModel === expected.modelId) {
    return;
  }
  throw new Error(
    `ccc-fusion response model mismatch: configured ${expected.provider}/${expected.modelId}, provider reported ${responseModel}`,
  );
}

function restoreCccStreamRequestModel<TStream extends AsyncIterable<any> & {
  result: () => Promise<any>;
}>(source: TStream, expectedModelId: string): TStream {
  const restore = (message: unknown): void => {
    if (message && typeof message === "object") {
      (message as { model?: string }).model = expectedModelId;
    }
  };
  return {
    async *[Symbol.asyncIterator]() {
      for await (const event of source) {
        if (event && typeof event === "object") {
          restore((event as { partial?: unknown }).partial);
          restore((event as { message?: unknown }).message);
        }
        yield event;
      }
    },
    async result() {
      const result = await source.result();
      restore(result);
      return result;
    },
  } as unknown as TStream;
}

function cccProviderAttemptEvidenceDigest(value: unknown): string {
  return createHash("sha256")
    .update(canonicalCccPrdJson(value), "utf8")
    .digest("hex");
}

function exactObjectKeys(value: Record<string, unknown>, expected: string[], label: string): void {
  const keys = Object.keys(value).sort(compareCccPrdCodeUnits);
  const expectedKeys = [...expected].sort(compareCccPrdCodeUnits);
  if (canonicalCccPrdJson(keys) !== canonicalCccPrdJson(expectedKeys)) {
    throw new Error(`${label} must expose exactly ${expectedKeys.join(", ")}`);
  }
}

/*
FNXC:CccPlanningProviderSeam 2026-10-14-14:05:
The provider-attempt seam carries campaign scopes and request-to-code planning scopes (CONTRACT-v3 section 2.12, D9). Its asserts read only the route fields of a scope's binding, so they take the view scope; the campaign types stay instances of the views, which the three aliases below check at compile time.
*/
type CccProviderAttemptViewScope = import("./agent-runtime.js").CccProviderAttemptScopeView;
type CccProviderAttemptViewBinding = CccProviderAttemptBinding<CccProviderAttemptViewScope>;
type CccProviderAttemptViewHold = Extract<import("./agent-runtime.js").CccProviderControllerDecisionView, { kind: "hold" }>;
type CccProviderAttemptRouteRefusalReason = import("./agent-runtime.js").CccProviderAttemptRefusalReason;
type _CccCampaignScopeIsView = CccAssertType<CccProviderAttemptScope extends CccProviderAttemptViewScope ? true : false>;
type _CccCampaignDecisionIsView = CccAssertType<
  CccCampaignProviderControllerDecision extends import("./agent-runtime.js").CccProviderControllerDecisionView ? true : false
>;
type _CccCampaignSettlementIsView = CccAssertType<
  import("./agent-runtime.js").CccProviderAttemptSettlementInputOf<CccProviderAttemptScope> extends CccProviderAttemptSettlementInput
    ? true
    : false
>;
type CccAssertType<T extends true> = T;

/**
 * A planning or planning-linked route refusal (D10): a missing or mismatched
 * terminal route receipt, effective-route drift, or a provider error event.
 * Thrown out of the stream's slot loop after the attempt settled exactly once
 * as `proved_failed`, so nothing retries the refused slot.
 */
export class CccProviderRouteReceiptError extends Error {
  readonly code = "CCC_PROVIDER_ROUTE_RECEIPT_REFUSED" as const;

  constructor(
    readonly reason: CccProviderAttemptRouteRefusalReason,
    readonly requested: Readonly<{ provider: string; model: string }>,
    readonly observed: Readonly<{ provider: string; model: string }> | null,
  ) {
    super(
      `ccc-fusion provider route refused (${reason}): requested ${requested.provider}/${requested.model}, `
      + `observed ${observed ? `${observed.provider}/${observed.model}` : "none"}`,
    );
    this.name = "CccProviderRouteReceiptError";
  }
}

/**
 * Symbol key under which a binding factory records the route it bound on the
 * frozen controller. A symbol key keeps the controller's own string keys
 * exactly `preDispatch` and `reconcile`.
 */
export const CCC_PROVIDER_ATTEMPT_ROUTE_MARKER: unique symbol = Symbol.for("ccc-fusion.provider-attempt-route.v1");

const CCC_PROVIDER_ATTEMPT_SCOPE_KINDS: ReadonlySet<unknown> = new Set(["campaign", "planning", "planning-linked-writer"]);
const CCC_SESSION_TOOL_POLICY_ID = /^(?:ccc-(?:author|researcher|critic|writer)-(?:probe-)?tools\.v1|ccc-linked-writer-tools\.v1)$/;
const CCC_LINKED_WRITER_TOOL_POLICY_ID = "ccc-linked-writer-tools.v1";

/** Planning and planning-linked-writer scopes settle route refusals themselves (D10); campaign scope never does. */
function cccProviderAttemptIsPlanningScope(binding: CccProviderAttemptViewBinding): boolean {
  return binding.scopeKind === "planning" || binding.scopeKind === "planning-linked-writer";
}

function requireCccFrozenStringList(value: unknown, label: string): readonly string[] {
  if (!Array.isArray(value) || !Object.isFrozen(value)) {
    throw new Error(`${label} must be a frozen array`);
  }
  if (value.some((entry) => typeof entry !== "string" || entry.length === 0)) {
    throw new Error(`${label} must contain only non-empty strings`);
  }
  return value as readonly string[];
}

function validateCccSessionToolPolicy(value: unknown, scopeKind: unknown): void {
  const label = "cccProviderAttemptBinding.toolPolicy";
  if (!value || typeof value !== "object" || Array.isArray(value) || !Object.isFrozen(value)) {
    throw new Error(`${label} must be a frozen object`);
  }
  const policy = value as Record<string, unknown>;
  exactObjectKeys(policy, ["allowedTools", "deniedNames", "policyId", "readRoots", "toolsetDigest", "writeRoots"], label);
  if (typeof policy.policyId !== "string" || !CCC_SESSION_TOOL_POLICY_ID.test(policy.policyId)) {
    throw new Error(`${label}.policyId is not an admitted session tool policy`);
  }
  const linkedWriterPolicy = policy.policyId === CCC_LINKED_WRITER_TOOL_POLICY_ID;
  if (scopeKind === "planning-linked-writer" && !linkedWriterPolicy) {
    throw new Error(`${label}.policyId must be ${CCC_LINKED_WRITER_TOOL_POLICY_ID} for a planning-linked-writer scope`);
  }
  if (scopeKind === "planning" && linkedWriterPolicy) {
    throw new Error(`${label}.policyId ${CCC_LINKED_WRITER_TOOL_POLICY_ID} is only for a planning-linked-writer scope`);
  }
  const allowedTools = requireCccFrozenStringList(policy.allowedTools, `${label}.allowedTools`);
  if (allowedTools.length === 0) {
    throw new Error(`${label}.allowedTools must not be empty`);
  }
  for (let index = 1; index < allowedTools.length; index += 1) {
    if (compareCccPrdCodeUnits(allowedTools[index - 1]!, allowedTools[index]!) >= 0) {
      throw new Error(`${label}.allowedTools must be sorted and unique`);
    }
  }
  if (typeof policy.toolsetDigest !== "string" || !/^[a-f0-9]{64}$/.test(policy.toolsetDigest)) {
    throw new Error(`${label}.toolsetDigest must be a sha256 hex digest`);
  }
  requireCccFrozenStringList(policy.readRoots, `${label}.readRoots`);
  requireCccFrozenStringList(policy.deniedNames, `${label}.deniedNames`);
  const writeRoots = requireCccFrozenStringList(policy.writeRoots, `${label}.writeRoots`);
  const writerPolicy = linkedWriterPolicy || policy.policyId.startsWith("ccc-writer-");
  if (!writerPolicy && writeRoots.length > 0) {
    throw new Error(`${label}.writeRoots must be empty unless the role class is writer`);
  }
}

/*
FNXC:CccPlanningProviderSeam 2026-10-14-18:41:
Errata E7-0 and E7-P item 7. The bound route is exactly five strings, one exported type, written only by attachCccProviderAttemptBoundRoute and read only by readCccProviderAttemptBoundRoute. Card WR attaches it where it creates a linked-writer session, from the five values card BF supplies in its core data (BF never imports the engine); the planning factory attaches it for a planning session. The writer returns a new frozen controller whose own string keys stay exactly preDispatch and reconcile, so it works on a controller that is already frozen.
*/
/** The route a binding's controller is bound to, recorded under CCC_PROVIDER_ATTEMPT_ROUTE_MARKER (D48). */
export type CccProviderAttemptBoundRoute = Readonly<{
  providerId: string;
  modelId: string;
  transport: string;
  roleClass: string;
  toolsetDigest: string;
}>;

const CCC_PROVIDER_ATTEMPT_BOUND_ROUTE_KEYS = Object.freeze(
  ["modelId", "providerId", "roleClass", "toolsetDigest", "transport"] as const,
);

/**
 * Returns a frozen controller that forwards both methods to `controller` and carries a frozen copy of exactly the
 * five `route` values under CCC_PROVIDER_ATTEMPT_ROUTE_MARKER. Refuses an empty or missing route value, a controller
 * whose own keys are not exactly preDispatch and reconcile, and a controller that already carries a bound route.
 */
export function attachCccProviderAttemptBoundRoute<S extends CccProviderAttemptViewScope>(
  controller: import("./agent-runtime.js").CccProviderAttemptController<S>,
  route: CccProviderAttemptBoundRoute,
): import("./agent-runtime.js").CccProviderAttemptController<S> {
  const label = "attachCccProviderAttemptBoundRoute";
  if (!controller || typeof controller !== "object" || Array.isArray(controller)) {
    throw new Error(`${label} controller must be an object`);
  }
  exactObjectKeys(controller as unknown as Record<string, unknown>, ["preDispatch", "reconcile"], `${label} controller`);
  if (typeof controller.preDispatch !== "function" || typeof controller.reconcile !== "function") {
    throw new Error(`${label} controller methods must be functions`);
  }
  if ((controller as unknown as Record<PropertyKey, unknown>)[CCC_PROVIDER_ATTEMPT_ROUTE_MARKER] !== undefined) {
    throw new Error(`${label} controller already carries a bound route`);
  }
  const values = (route ?? {}) as Record<string, unknown>;
  for (const key of CCC_PROVIDER_ATTEMPT_BOUND_ROUTE_KEYS) {
    if (typeof values[key] !== "string" || (values[key] as string).length === 0) {
      throw new Error(`${label} bound route ${key} must be a non-empty string`);
    }
  }
  const bound: CccProviderAttemptBoundRoute = Object.freeze({
    providerId: route.providerId,
    modelId: route.modelId,
    transport: route.transport,
    roleClass: route.roleClass,
    toolsetDigest: route.toolsetDigest,
  });
  return Object.freeze({
    preDispatch: (input: CccCampaignProviderDispatchInput) => controller.preDispatch(input),
    reconcile: (input: import("./agent-runtime.js").CccProviderAttemptSettlementInputOf<S>) => controller.reconcile(input),
    [CCC_PROVIDER_ATTEMPT_ROUTE_MARKER]: bound,
  });
}

/*
FNXC:CccPlanningProviderSeam 2026-10-14-17:37:
Repair 1 (errata E5-P1 items 3 and 9). The bound-route marker also carries the route binding's role class and toolset digest, so session creation can check the tool policy against the binding it was issued for. createCccPlanningProviderAttemptBinding writes all five fields, and card WR attaches the same five for a planning-linked writer from card BF's core data (E7-0).
*/
/** The route a planning binding factory recorded on its frozen controller, if any. */
function readCccProviderAttemptBoundRoute(binding: CccProviderAttemptViewBinding): CccProviderAttemptBoundRoute | undefined {
  const route = (binding.controller as unknown as Record<PropertyKey, unknown>)[CCC_PROVIDER_ATTEMPT_ROUTE_MARKER];
  if (route === undefined) return undefined;
  if (!route || typeof route !== "object" || Array.isArray(route) || !Object.isFrozen(route)) {
    throw new Error("cccProviderAttemptBinding.controller bound route must be a frozen object");
  }
  exactObjectKeys(
    route as Record<string, unknown>,
    ["modelId", "providerId", "roleClass", "toolsetDigest", "transport"],
    "cccProviderAttemptBinding.controller bound route",
  );
  const { providerId, modelId, transport, roleClass, toolsetDigest } = route as Record<string, unknown>;
  if (
    typeof providerId !== "string" || typeof modelId !== "string" || typeof transport !== "string"
    || typeof roleClass !== "string" || typeof toolsetDigest !== "string"
  ) {
    throw new Error("cccProviderAttemptBinding.controller bound route must contain strings");
  }
  return { providerId, modelId, transport, roleClass, toolsetDigest };
}

/*
FNXC:CccPlanningProviderSeam 2026-10-14-17:37:
Errata E5-P1 item 9. A planning tool policy must be the one issued for its binding: its role class (read from the policy id) and toolset digest equal the bound route's, its allowed tools equal K1's cccPlanningSessionToolNames for that role class, scope kind and probe mode, and its denied names include every CCC_PLANNING_DENIED_NAMES entry. The role class is compared first, because the expected toolset depends on it.
*/
function assertCccSessionToolPolicyMatchesBinding(
  policy: import("./agent-runtime.js").CccSessionToolPolicy,
  scopeKind: "planning" | "planning-linked-writer",
  route: CccProviderAttemptBoundRoute,
): void {
  const label = "cccProviderAttemptBinding.toolPolicy";
  const linkedWriterPolicy = policy.policyId === CCC_LINKED_WRITER_TOOL_POLICY_ID;
  const match = /^ccc-(author|researcher|critic|writer)-(probe-)?tools\.v1$/.exec(policy.policyId);
  const policyRoleClass = linkedWriterPolicy ? "writer" : match?.[1];
  if (policyRoleClass === undefined || policyRoleClass !== route.roleClass) {
    throw new Error(
      `${label}.policyId role class ${String(policyRoleClass)} is not the route binding's role class ${route.roleClass}`,
    );
  }
  const probe = !linkedWriterPolicy && match?.[2] !== undefined;
  const expectedTools = cccPlanningSessionToolNames({
    roleClass: route.roleClass as Parameters<typeof cccPlanningSessionToolNames>[0]["roleClass"],
    scopeKind,
    probe,
  });
  if (canonicalCccPrdJson([...policy.allowedTools]) !== canonicalCccPrdJson([...expectedTools])) {
    throw new Error(
      `${label}.allowedTools must equal the ${route.roleClass}${probe ? " probe" : ""} toolset for a ${scopeKind} session`,
    );
  }
  const missingDenied = CCC_PLANNING_DENIED_NAMES.filter((name) => !policy.deniedNames.includes(name));
  if (missingDenied.length > 0) {
    throw new Error(`${label}.deniedNames must include ${missingDenied.join(", ")}`);
  }
  if (policy.toolsetDigest !== route.toolsetDigest) {
    throw new Error(`${label}.toolsetDigest must equal the route binding's toolsetDigest`);
  }
}

/** Pi 0.81.1's required operation functions for each confined file tool (CccConfinedFsOperations). */
const CCC_CONFINED_FS_OPERATIONS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  read: Object.freeze(["readFile", "access"]),
  write: Object.freeze(["writeFile", "mkdir"]),
  edit: Object.freeze(["readFile", "writeFile", "access"]),
  ls: Object.freeze(["exists", "stat", "readdir"]),
  find: Object.freeze(["exists", "glob"]),
});

/*
FNXC:CccPlanningProviderSeam 2026-10-14-17:37:
Errata E5-P1 items 8 and 12. A planning confinement is shape-checked at session creation, the file operations first: each of read, write, edit, ls and find must be an object with Pi 0.81.1's required functions (find needs glob, so Pi never falls back to fd). When the tool policy allows bash, the confined bash must be an object with exec and with the dispose that returns the closure result (card X1c's shape, checked structurally with no X1c import).
*/
function assertCccConfinementShape(confinement: unknown, policyAllowsBash: boolean, label: string): void {
  const record = confinement as Record<string, unknown>;
  const fs = record.fs;
  if (!fs || typeof fs !== "object" || Array.isArray(fs)) {
    throw new Error(`${label} cccConfinement.fs must be an object of confined file operations`);
  }
  for (const [operationSet, functions] of Object.entries(CCC_CONFINED_FS_OPERATIONS)) {
    const operations = (fs as Record<string, unknown>)[operationSet];
    if (!operations || typeof operations !== "object" || Array.isArray(operations)) {
      throw new Error(`${label} cccConfinement.fs.${operationSet} must be an object`);
    }
    for (const name of functions) {
      if (typeof (operations as Record<string, unknown>)[name] !== "function") {
        throw new Error(`${label} cccConfinement.fs.${operationSet}.${name} must be a function`);
      }
    }
  }
  if (!policyAllowsBash) return;
  const bash = record.bash;
  if (bash === null || bash === undefined) {
    throw new Error(`${label} toolPolicy allows bash but cccConfinement.bash is ${bash === null ? "null" : "missing"}`);
  }
  if (typeof bash !== "object" || Array.isArray(bash)) {
    throw new Error(`${label} cccConfinement.bash must be an object`);
  }
  for (const name of ["exec", "dispose"]) {
    if (typeof (bash as Record<string, unknown>)[name] !== "function") {
      throw new Error(`${label} cccConfinement.bash.${name} must be a function`);
    }
  }
}

/*
FNXC:CccPlanningProviderSeam 2026-10-14-14:55:
Session creation for a planning or planning-linked-writer binding (CONTRACT-v3 section 2.12, D48). Pi selects the Fusion terminal route receipt adapter only for the session's default provider (registration below), and any other provider streams through unpatched pi-ai, so a bound route must be the default provider among the registered custom providers. The stream guard, provider pin check and confinement are required here and the pin check runs before any provider is registered; using the guard and the confinement is left to the session cards.
*/
/*
FNXC:CccPlanningProviderSeam 2026-10-14-17:37:
Repair 1 (errata E5-P1 item 3). D48 fails closed for both planning scope kinds: a planning or planning-linked-writer binding whose controller carries no CCC_PROVIDER_ATTEMPT_ROUTE_MARKER is refused, as is a bound provider that is not the default provider. Card WR attaches the marker to a linked writer's controller with attachCccProviderAttemptBoundRoute (E7-0).
*/
/*
FNXC:CccPlanningProviderSeam 2026-10-14-18:41:
Errata E7-P item 5. The bound model must be the session's default model as well as its provider, checked here before any provider call. Card WR's linked-writer controller has no route-drift check of its own, so without this a linked writer whose default model differs from its bound route would spend one provider call before the terminal receipt refused it. The check applies to planning bindings too, which closes the same gap for a planning binding whose controller was marked with attachCccProviderAttemptBoundRoute rather than built by the planning factory.
*/
function assertCccPlanningSessionBinding(
  options: AgentOptions,
  binding: CccProviderAttemptViewBinding | undefined,
  providers: ReturnType<typeof readCustomProviders>,
): void {
  if (!binding) return;
  if (binding.toolPolicy !== undefined && !options.cccConfinement) {
    throw new Error("cccProviderAttemptBinding.toolPolicy requires cccConfinement");
  }
  if (!cccProviderAttemptIsPlanningScope(binding)) return;
  const scopeKind = binding.scopeKind as "planning" | "planning-linked-writer";
  const label = `ccc-fusion ${scopeKind} binding`;
  if (binding.receiptAdapterId !== "terminal-route-sse-comments.v1") {
    throw new Error(`${label} requires the terminal-route-sse-comments.v1 receipt adapter (D48)`);
  }
  if (binding.terminalRouteMembers !== undefined) {
    throw new Error(`${label} must not carry terminalRouteMembers`);
  }
  if (binding.toolPolicy === undefined) {
    throw new Error(`${label} requires a toolPolicy`);
  }
  const route = readCccProviderAttemptBoundRoute(binding);
  if (route === undefined) {
    throw new Error(
      `${label} controller carries no bound route under CCC_PROVIDER_ATTEMPT_ROUTE_MARKER; `
      + "build it with createCccPlanningProviderAttemptBinding or attach the marker (D48)",
    );
  }
  if (route.providerId !== options.defaultProvider) {
    throw new Error(
      `ccc-fusion planning binding provider ${route.providerId} must be the session default provider `
      + `${String(options.defaultProvider)} (D48)`,
    );
  }
  if (route.modelId !== options.defaultModelId) {
    throw new Error(
      `${label} model ${route.modelId} must be the session default model ${String(options.defaultModelId)} (D48)`,
    );
  }
  assertCccSessionToolPolicyMatchesBinding(binding.toolPolicy, scopeKind, route);
  const defaultProvider = providers.find(
    (candidate) => customProviderRegistryKey(candidate, providers) === options.defaultProvider,
  );
  if (!defaultProvider) {
    throw new Error(
      `${label} default provider ${String(options.defaultProvider)} is not a registered custom provider, `
      + "so the receipt adapter cannot be selected (D48)",
    );
  }
  if (!options.cccStreamGuard) {
    throw new Error(`${label} requires cccStreamGuard`);
  }
  if (typeof options.cccProviderPinCheck !== "function") {
    throw new Error(`${label} requires cccProviderPinCheck`);
  }
  if (!options.cccConfinement) {
    throw new Error(`${label} requires cccConfinement`);
  }
  assertCccConfinementShape(options.cccConfinement, binding.toolPolicy.allowedTools.includes("bash"), label);
  options.cccProviderPinCheck(providers);
}

function validateCccProviderAttemptBinding(input: unknown): CccProviderAttemptViewBinding | undefined {
  if (input === undefined) return undefined;
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("cccProviderAttemptBinding must be a frozen object");
  }
  if (!Object.isFrozen(input)) {
    throw new Error("cccProviderAttemptBinding must be frozen");
  }
  const bindingRecord = input as Record<string, unknown>;
  exactObjectKeys(
    bindingRecord,
    [
      ...(bindingRecord.receiptAdapterId === undefined
        ? ["controller", "turnKey"]
        : bindingRecord.terminalRouteMembers === undefined
          ? ["controller", "receiptAdapterId", "turnKey"]
          : ["controller", "receiptAdapterId", "terminalRouteMembers", "turnKey"]),
      ...(bindingRecord.scopeKind === undefined ? [] : ["scopeKind"]),
      ...(bindingRecord.toolPolicy === undefined ? [] : ["toolPolicy"]),
    ],
    "cccProviderAttemptBinding",
  );
  const binding = bindingRecord;
  if (typeof binding.turnKey !== "string" || binding.turnKey.trim().length === 0) {
    throw new Error("cccProviderAttemptBinding.turnKey must be a non-empty string");
  }
  if (
    binding.receiptAdapterId !== undefined
    && binding.receiptAdapterId !== "terminal-route-sse-comments.v1"
  ) {
    throw new Error("cccProviderAttemptBinding.receiptAdapterId is unsupported");
  }
  if (binding.terminalRouteMembers !== undefined) {
    if (!Array.isArray(binding.terminalRouteMembers) || binding.terminalRouteMembers.length === 0) {
      throw new Error("cccProviderAttemptBinding.terminalRouteMembers must be a non-empty frozen array");
    }
    if (!Object.isFrozen(binding.terminalRouteMembers)) {
      throw new Error("cccProviderAttemptBinding.terminalRouteMembers must be frozen");
    }
    const seen = new Set<string>();
    binding.terminalRouteMembers.forEach((candidate: unknown, index: number) => {
      if (!candidate || typeof candidate !== "object" || Array.isArray(candidate) || !Object.isFrozen(candidate)) {
        throw new Error(`cccProviderAttemptBinding.terminalRouteMembers[${index}] must be a frozen object`);
      }
      exactObjectKeys(candidate as Record<string, unknown>, ["model", "provider"], `cccProviderAttemptBinding.terminalRouteMembers[${index}]`);
      const { provider, model } = candidate as Record<string, unknown>;
      if (
        typeof provider !== "string" || provider.length === 0 || provider !== provider.trim()
        || typeof model !== "string" || model.length === 0 || model !== model.trim()
      ) {
        throw new Error(`cccProviderAttemptBinding.terminalRouteMembers[${index}] must contain canonical provider/model strings`);
      }
      const key = `${provider}\u0000${model}`;
      if (seen.has(key)) throw new Error("cccProviderAttemptBinding.terminalRouteMembers must not contain duplicates");
      seen.add(key);
    });
  }
  if (binding.scopeKind !== undefined && !CCC_PROVIDER_ATTEMPT_SCOPE_KINDS.has(binding.scopeKind)) {
    throw new Error("cccProviderAttemptBinding.scopeKind must be campaign, planning or planning-linked-writer");
  }
  if (binding.toolPolicy !== undefined) {
    // E5-P1 item 9: a tool policy is checked against a planning route binding, which a campaign scope does not have.
    if (binding.scopeKind !== "planning" && binding.scopeKind !== "planning-linked-writer") {
      throw new Error("cccProviderAttemptBinding.toolPolicy is only for planning or planning-linked-writer scope");
    }
    validateCccSessionToolPolicy(binding.toolPolicy, binding.scopeKind);
  }
  const controller = binding.controller;
  if (!controller || typeof controller !== "object" || Array.isArray(controller)) {
    throw new Error("cccProviderAttemptBinding.controller must be a frozen object");
  }
  if (!Object.isFrozen(controller)) {
    throw new Error("cccProviderAttemptBinding.controller must be frozen");
  }
  exactObjectKeys(controller as Record<string, unknown>, ["preDispatch", "reconcile"], "cccProviderAttemptBinding.controller");
  const controllerRecord = controller as Record<string, unknown>;
  if (typeof controllerRecord.preDispatch !== "function" || typeof controllerRecord.reconcile !== "function") {
    throw new Error("cccProviderAttemptBinding.controller methods must be functions");
  }
  return input as CccProviderAttemptViewBinding;
}

type CccProviderAttemptSubmittedReconciliation =
  import("./agent-runtime.js").CccProviderAttemptSettlementInputOf<CccProviderAttemptViewScope>;

type CccProviderAttemptSessionState = {
  nextSlot: number;
  tail?: Promise<void>;
  /** Planning-scope route refusals this session settled, by dispatch key (D10, item 42). */
  routeRefusals: Map<string, CccProviderRouteReceiptError>;
};

function createCccProviderAttemptSessionState(): CccProviderAttemptSessionState {
  return { nextSlot: 1, routeRefusals: new Map() };
}

function cccProviderAttemptHoldError(decision: CccProviderAttemptViewHold, dispatchKey: string): Error {
  if (decision.reason === "terminal") {
    return new Error(`ccc-fusion provider attempt ${dispatchKey} is already ${decision.scope.state ?? "terminal"}`);
  }
  return new Error(`ccc-fusion provider attempt ${dispatchKey} is still dispatched_unknown`);
}

function assertCccProviderAttemptDoneMatchesResult(event: unknown, result: unknown): void {
  const message = event && typeof event === "object" ? (event as { message?: unknown }).message : undefined;
  if (canonicalCccPrdJson(message) !== canonicalCccPrdJson(result)) {
    throw new Error("ccc-fusion provider attempt terminal done event did not match stream result");
  }
}

function cccProviderAttemptStreamFailure(error: unknown): Error {
  if (error instanceof Error) return error;
  if (error && typeof error === "object") {
    const message = (error as { errorMessage?: unknown; message?: unknown }).errorMessage
      ?? (error as { errorMessage?: unknown; message?: unknown }).message;
    if (typeof message === "string" && message.trim().length > 0) {
      return new Error(message);
    }
  }
  return new Error("ccc-fusion provider attempt stream failed");
}

/*
FNXC:CccEffectiveRouteRoundTrip 2026-08-02-00:00:
`reconcileCccProviderAttempt` records the submitted effective-route receipt into
the terminal evidence it returns, so the reconciled terminal carries an
`effectiveRoute` key whenever this transport submitted one. It persists the
receipt fields only: `fallbackReason` is an input-only refusal probe (a non-null
value is rejected outright as unadmitted campaign fallback) and is validated then
dropped rather than recorded. Project the submitted receipt the same way so the
terminal comparison stays an EXACT round-trip check — the store must return
precisely the evidence this transport handed it, receipt included — instead of
refusing the receipt it was designed to persist.
*/
function persistedCccProviderAttemptEffectiveRoute(
  submitted: NonNullable<CccProviderAttemptSubmittedReconciliation["effectiveRoute"]>,
): Record<string, unknown> {
  const { fallbackReason: _fallbackReason, ...persisted } = submitted;
  return persisted;
}

function assertCccProviderAttemptReconciledScope(
  requested: CccProviderAttemptSubmittedReconciliation,
  observed: CccProviderAttemptViewScope,
): void {
  const requestedIdentity = {
    attemptKey: requested.attemptKey,
    controllerToken: requested.controllerToken,
    taskId: requested.taskId,
    semanticTaskId: requested.semanticTaskId,
    campaignDeadlineAt: requested.campaignDeadlineAt,
    turnKey: requested.turnKey,
    dispatchKey: requested.dispatchKey,
    attemptOrdinal: requested.attemptOrdinal,
    requestCount: requested.requestCount,
    binding: requested.binding,
  };
  const observedIdentity = {
    attemptKey: observed.attemptKey,
    controllerToken: observed.controllerToken,
    taskId: observed.taskId,
    semanticTaskId: observed.semanticTaskId,
    campaignDeadlineAt: observed.campaignDeadlineAt,
    turnKey: observed.turnKey,
    dispatchKey: observed.dispatchKey,
    attemptOrdinal: observed.attemptOrdinal,
    requestCount: observed.requestCount,
    binding: observed.binding,
  };
  if (canonicalCccPrdJson(observedIdentity) !== canonicalCccPrdJson(requestedIdentity)) {
    throw new Error("ccc-fusion provider attempt reconciliation identity mismatch");
  }
  // A planning-scope refusal settles proved_failed through this same exact round-trip check (D10).
  if (observed.state !== requested.outcome) {
    throw new Error(`ccc-fusion provider attempt reconciliation did not return ${requested.outcome} state: ${observed.state}`);
  }
  const expectedTerminal = {
    kind: "reconciled",
    state: requested.outcome,
    evidenceDigest: requested.evidenceDigest,
    observerId: requested.observerId,
    ...(requested.effectiveRoute
      ? { effectiveRoute: persistedCccProviderAttemptEffectiveRoute(requested.effectiveRoute) }
      : {}),
  };
  if (canonicalCccPrdJson(observed.terminal) !== canonicalCccPrdJson(expectedTerminal)) {
    throw new Error("ccc-fusion provider attempt reconciliation terminal evidence mismatch");
  }
}

function assertCccProviderAttemptScopeAssociation(
  request: CccCampaignProviderDispatchInput,
  scope: CccProviderAttemptViewScope,
  label: string,
): void {
  if (scope.turnKey !== request.turnKey) {
    throw new Error(`ccc-fusion ${label} scope mismatch: turnKey`);
  }
  if (scope.dispatchKey !== request.dispatchKey) {
    throw new Error(`ccc-fusion ${label} scope mismatch: dispatchKey`);
  }
  if (scope.binding.taskId !== scope.taskId) {
    throw new Error(`ccc-fusion ${label} scope mismatch: binding.taskId`);
  }
  if (scope.binding.providerId !== request.providerId) {
    throw new Error(`ccc-fusion ${label} scope mismatch: binding.providerId`);
  }
  if (scope.binding.modelId !== request.modelId) {
    throw new Error(`ccc-fusion ${label} scope mismatch: binding.modelId`);
  }
  if (scope.binding.transport !== request.transport) {
    throw new Error(`ccc-fusion ${label} scope mismatch: binding.transport`);
  }
}

function assertCccProviderAttemptPermitScope(
  request: CccCampaignProviderDispatchInput,
  scope: CccProviderAttemptViewScope,
): void {
  assertCccProviderAttemptScopeAssociation(request, scope, "dispatch-permit");
  if (scope.state !== "dispatched_unknown") {
    throw new Error(`ccc-fusion dispatch-permit scope must be dispatched_unknown, got ${scope.state}`);
  }
  if (scope.terminal !== undefined) {
    throw new Error("ccc-fusion dispatch-permit scope must not include terminal evidence");
  }
}

function assertCccProviderAttemptProvedFailedTerminalScope(scope: CccProviderAttemptViewScope): void {
  const terminal = scope.terminal;
  if (!terminal || typeof terminal !== "object" || Array.isArray(terminal)) {
    throw new Error("ccc-fusion terminal hold scope must include proved_failed terminal evidence");
  }
  if (terminal.kind === "not-dispatched") {
    exactObjectKeys(terminal as unknown as Record<string, unknown>, ["kind", "state"], "ccc-fusion proved_failed terminal evidence");
    const rawTerminal = terminal as unknown as Record<string, unknown>;
    if (rawTerminal.state !== "proved_failed") {
      throw new Error(`ccc-fusion terminal hold scope proved_failed evidence has wrong state: ${String(rawTerminal.state)}`);
    }
    return;
  }
  if (terminal.kind === "reconciled") {
    exactObjectKeys(
      terminal as unknown as Record<string, unknown>,
      ["evidenceDigest", "kind", "observerId", "state"],
      "ccc-fusion proved_failed terminal evidence",
    );
    if (terminal.state !== "proved_failed") {
      throw new Error(`ccc-fusion terminal hold scope proved_failed evidence has wrong state: ${terminal.state}`);
    }
    if (typeof terminal.evidenceDigest !== "string" || !/^[a-f0-9]{64}$/.test(terminal.evidenceDigest)) {
      throw new Error("ccc-fusion terminal hold scope proved_failed evidence has invalid evidenceDigest");
    }
    if (typeof terminal.observerId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,255}$/.test(terminal.observerId)) {
      throw new Error("ccc-fusion terminal hold scope proved_failed evidence has invalid observerId");
    }
    return;
  }
  throw new Error("ccc-fusion terminal hold scope has invalid proved_failed terminal evidence");
}

const CCC_PLANNING_ROUTE_BINDING_KIND = "ccc-planning-route.v1";

/*
FNXC:CccPlanningProviderSeam 2026-10-14-17:37:
Errata E5-P1 item 7. A planning controller's scope must never get campaign semantics. A scope whose binding is a planning route binding (kind ccc-planning-route.v1) is refused, permit or hold, before any provider call unless the session binding's scopeKind is planning. A planning-linked writer runs on campaign-shaped scopes (card BF), whose bindings carry no scope kind, so a linked-writer scope cannot be told apart from a campaign scope here and is not checked.
*/
/*
FNXC:CccPlanningProviderSeam 2026-10-14-18:41:
Errata E7-P item 6. The item-7 check needs the scope the controller returned, because a planning controller that a hand-built binding wraps carries no marker, so it cannot run on the binding before preDispatch. The check therefore returns its refusal, and the stream settles a refused dispatch permit once before throwing it (a hold reserved nothing and is only refused).
*/
function cccProviderAttemptScopeKindRefusal(
  binding: CccProviderAttemptViewBinding,
  scope: CccProviderAttemptViewScope,
  label: string,
): Error | undefined {
  const scopeBindingKind = (scope?.binding as unknown as { kind?: unknown } | undefined)?.kind;
  if (scopeBindingKind === CCC_PLANNING_ROUTE_BINDING_KIND && binding.scopeKind !== "planning") {
    return new Error(
      `ccc-fusion ${label} scope is a planning scope (${CCC_PLANNING_ROUTE_BINDING_KIND}) but the session binding is a `
      + `${binding.scopeKind ?? "campaign"} session binding`,
    );
  }
  return undefined;
}

/*
FNXC:CccPlanningProviderSeam 2026-10-14-18:41:
Errata E7-P item 4. A route value recorded in refusal evidence is at most CCC_PLANNING_AUDIT_STRING_MAX (256) characters: a longer value keeps a prefix and the sha256 of the whole value, so two long values stay distinguishable and the evidence stays bounded. A conflicting receipt records, per field, the first announced value that differs from the bound route (else the announced value), so the evidence names the route that conflicted, whichever order the upstream announced it in.
*/
function boundCccObservedRouteValue(value: string): string {
  if (value.length <= CCC_PLANNING_AUDIT_STRING_MAX) return value;
  const suffix = `...sha256:${createHash("sha256").update(value, "utf8").digest("hex")}`;
  let cut = CCC_PLANNING_AUDIT_STRING_MAX - suffix.length;
  const last = value.charCodeAt(cut - 1);
  if (last >= 0xd800 && last <= 0xdbff) cut -= 1;
  return `${value.slice(0, cut)}${suffix}`;
}

function boundCccObservedRoute(observed: CccOmniRouteObservation | null): CccOmniRouteObservation | null {
  if (!observed) return null;
  return { provider: boundCccObservedRouteValue(observed.provider), model: boundCccObservedRouteValue(observed.model) };
}

function readCccConflictingRouteObservation(
  event: Record<string, unknown>,
  requested: CccOmniRouteObservation,
): CccOmniRouteObservation | null {
  const announced = event.cccRouteObserved;
  if (!announced || typeof announced !== "object" || Array.isArray(announced)) return null;
  const pick = (values: unknown, boundValue: string): string | undefined => {
    if (!Array.isArray(values)) return undefined;
    const strings = values.filter((value): value is string => typeof value === "string");
    return strings.find((value) => value !== boundValue) ?? strings[0];
  };
  const provider = pick((announced as Record<string, unknown>).provider, requested.provider);
  const model = pick((announced as Record<string, unknown>).model, requested.model);
  if (provider === undefined && model === undefined) return null;
  return { provider: provider ?? "", model: model ?? "" };
}

/** Terminal-receipt failure kinds the receipt adapter marks on its error events (E5-P1 item 4). */
const CCC_ROUTE_FAILURE_KINDS: ReadonlySet<unknown> = new Set([
  "receipt-missing",
  "receipt-conflicting",
  "receipt-incomplete",
  "receipt-not-terminal",
]);

type CccPlanningErrorEventClass =
  | Readonly<{ kind: "aborted-or-unknown" }>
  | Readonly<{ kind: "transport" }>
  | Readonly<{ kind: "route"; routeFailure: string }>
  | Readonly<{ kind: "upstream" }>;

/*
FNXC:CccPlanningProviderSeam 2026-10-14-17:37:
Errata E5-P1 items 2 and 4. How a planning scope reads an error event from the receipt adapter. A caller abort (reason aborted) and a transport failure (cccTransportFailure: a terminated stream, socket reset, fetch failure or adapter timeout) are never settled, so the attempt stays dispatched_unknown (section 2.12 lost-connection rule). A terminal-receipt failure (cccRouteFailure) is a route refusal. Any other error is the upstream's own (an HTTP status or finish_reason error) and settles provider-error-event. Transport is read before a route failure, so an unknown outcome is never settled as a known one.
*/
/** Whether a terminal receipt names the bound route, by the same rule as a committed stream's receipt check. */
function cccOmniRouteReceiptMatches(expectation: CccOmniRouteExpectation, result: unknown): boolean {
  try {
    requireCccOmniRouteReceipt(expectation, undefined, result);
    return true;
  } catch {
    return false;
  }
}

function classifyCccPlanningErrorEvent(event: Record<string, unknown>): CccPlanningErrorEventClass {
  if (event.reason === "aborted") return { kind: "aborted-or-unknown" };
  if (event.cccTransportFailure === true) return { kind: "transport" };
  if (CCC_ROUTE_FAILURE_KINDS.has(event.cccRouteFailure)) {
    return { kind: "route", routeFailure: event.cccRouteFailure as string };
  }
  if (event.reason === "error") return { kind: "upstream" };
  return { kind: "aborted-or-unknown" };
}

function createCccProviderAttemptControlledStream(input: {
  binding: CccProviderAttemptViewBinding;
  state: CccProviderAttemptSessionState;
  omniRouteRequested?: CccOmniRouteExpectation;
  dispatch: (...args: any[]) => AsyncIterable<any> & { result: () => Promise<any> };
  model: any;
  dispatchModel: any;
  context: any;
  requestOptions: any;
}) {
  let failure: unknown;
  const outer = lazyStream(input.model, async () => {
    const priorTail = input.state.tail;
    let release!: () => void;
    input.state.tail = new Promise<void>((resolve) => { release = resolve; });
    let released = false;
    const releaseOnce = () => {
      if (released) return;
      released = true;
      release();
    };
    try {
      if (priorTail) {
        await priorTail.catch(() => undefined);
      }
      const planningScope = cccProviderAttemptIsPlanningScope(input.binding);
      const planningRequested = input.omniRouteRequested?.requested;
      if (planningScope && !planningRequested) {
        throw new Error("ccc-fusion planning provider attempt requires the terminal route receipt adapter");
      }
      let source!: AsyncIterable<any> & { result: () => Promise<any> };
      let scope!: CccProviderAttemptViewScope;

      /*
      FNXC:CccPlanningProviderSeam 2026-10-14-15:05:
      Planning-scope settlement (D10). A missing or mismatched terminal route receipt, or a provider error event, settles the attempt exactly once as proved_failed, with no effective route, the refusal reason and a digest over the refusal evidence. The settlement goes through the same exact round-trip check as a commit. Effective-route drift cannot reach here in planning scope: the permit check pins the scope's route to the request, and with the receipt adapter the effective fields are the requested Pi route.
      */
      /*
      FNXC:CccPlanningProviderSeam 2026-10-14-17:37:
      Repair 1 (errata E5-P1 items 1, 10 and 11). A route refusal is written to routeRefusals before its settlement is awaited, so a lost or malformed reconcile response cannot let a later stream on this session move past the refused slot. A provider-error-event keeps the observed terminal receipt in its evidence when the error carries one. Effective-route drift stays unreachable in planning scope (accepted, item 11), so there is no drift branch.
      */
      /*
      FNXC:CccPlanningProviderSeam 2026-10-14-18:43:
      Repair 2 (errata E7-P items 4 and 6). The refusal helpers are defined before the slot loop, because the item-6 refusal settles a dispatch permit inside it. Every observed route value in a refusal is bounded (boundCccObservedRoute). The only use of effective-route-drift is that item-6 refusal: a planning controller's scope under a session binding whose scopeKind is not "planning", where no provider request is sent. The receipt handling after a dispatch still has no drift branch (item 11). Its requested route is the binding's receipt-adapter route when there is one, else the Pi model.
      */
      const refusalRequested: CccOmniRouteObservation = planningRequested
        ?? splitCccProviderQualifiedModel(input.model.id)
        ?? { provider: String(input.model.provider), model: String(input.model.id) };
      const settlePlanningRefusal = async (refusal: CccProviderRouteReceiptError): Promise<void> => {
        const reconciliation: CccProviderAttemptSubmittedReconciliation = {
          ...scope,
          outcome: "proved_failed" as const,
          evidenceDigest: cccProviderAttemptEvidenceDigest({
            schema: "ccc-provider-route-refusal.v1",
            reason: refusal.reason,
            requested: refusal.requested,
            observed: refusal.observed,
            adapter: input.binding.receiptAdapterId ?? null,
          }),
          observerId: "pi",
          refusalReason: refusal.reason,
        };
        const reconciledScope = await input.binding.controller.reconcile(reconciliation);
        assertCccProviderAttemptReconciledScope(reconciliation, reconciledScope);
      };
      const planningRefusal = (
        reason: CccProviderAttemptRouteRefusalReason,
        observed: Readonly<{ provider: string; model: string }> | null,
      ) => new CccProviderRouteReceiptError(
        reason,
        { provider: refusalRequested.provider, model: refusalRequested.model },
        boundCccObservedRoute(observed),
      );
      /** Remembers the refused slot, then settles it once (D10, E5-P1 item 1). */
      const rememberAndSettleRefusal = async (refusal: CccProviderRouteReceiptError): Promise<void> => {
        input.state.routeRefusals.set(scope.dispatchKey, refusal);
        failure = refusal;
        await settlePlanningRefusal(refusal);
      };
      /** Remembers the refused slot, then settles it once, then throws out of the slot loop (D10). */
      const refusePlanningRoute = async (
        reason: "receipt-missing" | "receipt-mismatch",
        observed: Readonly<{ provider: string; model: string }> | null,
      ): Promise<never> => {
        const refusal = planningRefusal(reason, observed);
        await rememberAndSettleRefusal(refusal);
        throw refusal;
      };

      while (true) {
        const dispatchKey = `pi-stream:${input.state.nextSlot}`;
        const request = {
          turnKey: input.binding.turnKey,
          dispatchKey,
          providerId: String(input.model.provider),
          modelId: String(input.model.id),
          transport: "pi",
        } as const;
        const decision = await input.binding.controller.preDispatch(request);
        const scopeKindRefusal = cccProviderAttemptScopeKindRefusal(
          input.binding,
          decision.scope,
          decision.kind === "dispatch-permit" ? "dispatch-permit" : `${decision.reason} hold`,
        );
        if (scopeKindRefusal) {
          if (decision.kind === "dispatch-permit") {
            // E7-P item 6: the permit reserved this call, so settle it once, with no provider request, before refusing.
            assertCccProviderAttemptPermitScope(request, decision.scope);
            scope = decision.scope;
            await rememberAndSettleRefusal(planningRefusal("effective-route-drift", null));
          }
          throw scopeKindRefusal;
        }
        if (decision.kind === "dispatch-permit") {
          assertCccProviderAttemptPermitScope(request, decision.scope);
          scope = decision.scope;
          source = input.dispatch(input.dispatchModel, input.context, input.requestOptions);
          break;
        }
        assertCccProviderAttemptScopeAssociation(request, decision.scope, `${decision.reason} hold`);
        if (decision.reason === "terminal" && decision.scope.state === "proved_failed") {
          assertCccProviderAttemptProvedFailedTerminalScope(decision.scope);
          // A slot this session refused on its route never advances (D10, item 42); a provider-error
          // proved_failed slot still does (E2-1). Only planning scopes record refusals.
          const refusal = input.state.routeRefusals.get(dispatchKey);
          if (refusal) throw refusal;
          input.state.nextSlot += 1;
          continue;
        }
        throw cccProviderAttemptHoldError(decision, dispatchKey);
      }

      let terminalDoneEvent: unknown;
      let finalResultPromise: Promise<any> | undefined;
      let reconciled = false;
      let deliveredTerminal = false;
      const advanceAfterTerminalDelivery = () => {
        if (!reconciled || deliveredTerminal) return;
        deliveredTerminal = true;
        input.state.nextSlot += 1;
        releaseOnce();
      };
      const finalResult = async () => {
        if (!finalResultPromise) {
          finalResultPromise = Promise.resolve(source.result())
            .then(async (result) => {
              if (terminalDoneEvent === undefined) {
                throw failure instanceof Error
                  ? failure
                  : new Error("ccc-fusion provider attempt did not observe a terminal done event");
              }
              assertCccProviderAttemptDoneMatchesResult(terminalDoneEvent, result);
              // pi-ai's Usage type is non-optional, but transports that predate this
              // receipt wiring can still hand back a result without it; an all-zero
              // usage is indistinguishable from "never populated" and must not be
              // reported as a real receipt.
              const usage = result.usage;
              const hasUsage = usage != null && !(usage.input === 0 && usage.output === 0);
              let omniRoute: CccOmniRouteReceipt | undefined;
              try {
                omniRoute = input.omniRouteRequested
                  ? requireCccOmniRouteReceipt(input.omniRouteRequested, undefined, result)
                  : undefined;
              } catch (receiptError) {
                if (!planningScope) throw receiptError;
                // Planning scope: settle the refusal once, discard the response and leave the slot loop.
                const observed = readCccOmniRouteFinal(result) ?? null;
                return refusePlanningRoute(observed ? "receipt-mismatch" : "receipt-missing", observed);
              }
              const reconciliation: CccProviderAttemptSubmittedReconciliation = {
                ...scope,
                outcome: "committed" as const,
                evidenceDigest: cccProviderAttemptEvidenceDigest({
                  transport: "pi",
                  turnKey: input.binding.turnKey,
                  dispatchKey: `pi-stream:${input.state.nextSlot}`,
                  message: result,
                }),
                observerId: "pi",
                effectiveRoute: {
                  // OmniRoute's upstream identity is a separate terminal receipt.
                  // Keep the requested Pi registry route in the ordinary effective
                  // fields so a body-model alias cannot replace the campaign key.
                  effectiveProvider: input.omniRouteRequested ? input.model.provider : result.provider,
                  effectiveModel: input.omniRouteRequested
                    ? input.model.id
                    : result.responseModel ?? result.model,
                  usage: hasUsage ? { inputTokens: usage.input, outputTokens: usage.output } : null,
                  cost: hasUsage
                    ? { amountUsd: usage.cost.total, source: "pi-ai" }
                    : { kind: "unknown" as const, reason: "no-usage-in-stream" },
                  receiptSource: hasUsage ? "stream-usage" as const : "none" as const,
                  ...(omniRoute ? { omniRoute } : {}),
                },
              };
              const reconciledScope = await input.binding.controller.reconcile(reconciliation);
              assertCccProviderAttemptReconciledScope(reconciliation, reconciledScope);
              reconciled = true;
              return result;
            });
        }
        return finalResultPromise;
      };

      return {
        async *[Symbol.asyncIterator]() {
          try {
            for await (const event of source) {
              if (event && typeof event === "object" && (event as { type?: unknown }).type === "done") {
                terminalDoneEvent = event;
                await finalResult();
                yield event;
                advanceAfterTerminalDelivery();
                continue;
              }
              if (event && typeof event === "object" && (event as { type?: unknown }).type === "error") {
                const errorPayload = (event as { error?: unknown }).error;
                failure = cccProviderAttemptStreamFailure(errorPayload);
                if (planningScope) {
                  const errorClass = classifyCccPlanningErrorEvent(event as Record<string, unknown>);
                  const observed = readCccOmniRouteFinal(errorPayload) ?? null;
                  if (errorClass.kind === "route") {
                    // A terminal-receipt failure is a route refusal: settle once and never advance (E5-P1 item 4).
                    // A conflicting receipt keeps the route that conflicted in its evidence (E7-P item 4).
                    const conflicting = errorClass.routeFailure === "receipt-conflicting";
                    const routeObserved = observed
                      ?? (conflicting ? readCccConflictingRouteObservation(event as Record<string, unknown>, refusalRequested) : null);
                    await refusePlanningRoute(conflicting || routeObserved ? "receipt-mismatch" : "receipt-missing", routeObserved);
                  }
                  if (errorClass.kind === "upstream") {
                    // E7-0, E7-P item 3: a terminal receipt naming another route refuses receipt-mismatch and never
                    // retries, even when the upstream ended with finish_reason error.
                    if (observed && !cccOmniRouteReceiptMatches(input.omniRouteRequested!, errorPayload)) {
                      await refusePlanningRoute("receipt-mismatch", observed);
                    }
                    // A provider error is a known failed effect: settle it, and a retry may take the next slot (E2-1).
                    await settlePlanningRefusal(planningRefusal("provider-error-event", observed));
                    input.state.nextSlot += 1;
                  }
                  // An abort or a transport failure is never settled: the attempt stays dispatched_unknown.
                }
                yield event;
                return;
              }
              yield event;
            }
          } catch (error) {
            failure = error;
            throw error;
          } finally {
            if (!deliveredTerminal) releaseOnce();
          }
        },
        async result() {
          try {
            return await finalResult();
          } catch (error) {
            failure = error;
            releaseOnce();
            throw error;
          }
        },
      };
    } catch (error) {
      failure = error;
      releaseOnce();
      throw error;
    }
  });
  return {
    async *[Symbol.asyncIterator]() {
      for await (const event of outer) {
        yield event;
      }
    },
    async result() {
      const result = await outer.result();
      if (failure) {
        throw failure;
      }
      return result;
    },
  };
}

function isThinkingReasoningConflictError(message: string): boolean {
  return /cannot specify both\s+['"]?thinking['"]?\s+and\s+['"]?reasoning_effort['"]?/i.test(message);
}

function coercePreviewValue(value: unknown): string {
  if (value === null) return "null";
  if (value === undefined) return "undefined";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return String(value);
  }
  if (typeof value === "symbol") {
    return value.description ? `symbol(${value.description})` : "symbol";
  }
  if (typeof value === "function") {
    return `[function ${value.name || "anonymous"}]`;
  }
  return Object.prototype.toString.call(value);
}

function safePreviewJson(value: unknown): string {
  const seen = new WeakSet<object>();
  return JSON.stringify(value, (_key, candidate) => {
    if (typeof candidate === "object" && candidate !== null) {
      if (seen.has(candidate)) {
        return "[Circular]";
      }
      seen.add(candidate);
    }
    return candidate;
  });
}

export async function promptSessionAndCheck(session: AgentSession, prompt: string, options?: unknown): Promise<void> {
  clearSessionStateError(session);
  try {
    if (options === undefined) {
      await session.prompt(prompt);
    } else {
      await (session.prompt as any)(prompt, options);
    }
  } catch (error) {
    const campaignRefusal = cccProviderAttemptSessions.has(session as unknown as object) && error instanceof Error
      ? decodeCccCampaignPermanentSessionError(error.message)
      : null;
    if (campaignRefusal) throw campaignRefusal;
    throw error;
  }

  const stateError = getSessionStateError(session);
  if (stateError) {
    const campaignRefusal = cccProviderAttemptSessions.has(session as unknown as object)
      ? decodeCccCampaignPermanentSessionError(stateError)
      : null;
    if (campaignRefusal) throw campaignRefusal;
    // pi-coding-agent swallows its own exceptions into state.errorMessage
    // without preserving a stack. When the message looks like a generic
    // TypeError (undefined/null property access), dump the session transcript
    // shape so the malformed message can be identified next time.
    if (/Cannot read propert(y|ies) of (undefined|null)/i.test(stateError)) {
      try {
        const messages = (session as any).agent?.state?.messages ?? (session as any).state?.messages;
        if (Array.isArray(messages)) {
          const recent = messages.slice(-6).map((m: Record<string, unknown>, idx: number) => {
            const i = messages.length - 6 + idx;
            const content = m?.content;
            return {
              index: i < 0 ? idx : i,
              role: coercePreviewValue(m?.role),
              contentType: Array.isArray(content) ? `array(len=${content.length})` : typeof content,
              toolName: coercePreviewValue((m as { toolName?: unknown }).toolName),
              stopReason: coercePreviewValue((m as { stopReason?: unknown }).stopReason),
            };
          });
          piLog.error(`pi state error — transcript tail (${messages.length} msgs total): ${safePreviewJson(recent)}`);
        } else {
          piLog.error(`pi state error — state.messages is not an array: ${typeof messages}`);
        }
      } catch (inspectErr) {
        piLog.warn(`pi state error — failed to inspect transcript: ${inspectErr instanceof Error ? inspectErr.message : String(inspectErr)}`);
      }
    }
    // Some OpenAI-compatible providers (notably Moonshot/Kimi) end generation
    // with a non-standard `finish_reason: repeat` when their server-side
    // repetition detector trips. pi-ai surfaces this as a fatal state error,
    // but for our purposes the assistant turn is already complete — treat it
    // as a soft stop so the heartbeat keeps running.
    if (/Provider finish_reason:\s*repeat\b/i.test(stateError)) {
      piLog.warn(`pi state error — treating provider finish_reason=repeat as soft stop: ${stateError}`);
      clearSessionStateError(session);
      return;
    }
    // pi-ai's openai-codex-responses provider (Codex via ChatGPT-plan WebSocket)
    // surfaces transport drops as bare "WebSocket error" / "WebSocket closed".
    // The underlying ErrorEvent's `event.error` (cause/code) is dropped by
    // pi-ai's `extractWebSocketError` (it only inspects `event.message`), so
    // by the time we see the string the cause is gone. Tag the message with
    // the model identity so retry/transient classification can at least tell
    // which transport is unstable, and emit a structured warn for triage.
    if (/^WebSocket (error|closed)\b/i.test(stateError) || /WebSocket stream closed before response\.completed/i.test(stateError)) {
      const modelDesc = describeModel(session);
      piLog.warn(`pi state error — Codex WebSocket transport drop (model=${modelDesc}): ${stateError}`);
      throw new Error(`${stateError} (model=${modelDesc})`);
    }
    if (isModelAuthTierIncompatibilityError(stateError)) {
      const modelDesc = describeModel(session);
      const hint =
        "Operator action required: this agent's configured model is not supported by the current authentication tier. "
        + "Update the model selection in Settings → Models or configure a fallback model. "
        + "If using a ChatGPT account with Codex, use a Codex-supported model (not a GPT model).";
      piLog.error(`pi state error — model not supported for auth tier (model=${modelDesc}): ${stateError}`);
      throw new Error(`${stateError} (model=${modelDesc}). ${hint}`);
    }
    if (isUnsupportedMessageRoleError(stateError)) {
      const modelDesc = describeModel(session);
      const hint =
        "Operator action required: this agent's configured model/provider rejected a message role. Check the agent model selection and provider compatibility (imported non-default 'company' agents may default to an incompatible model+provider combination).";
      piLog.error(`pi state error — unsupported message role (model=${modelDesc}): ${stateError}`);
      throw new Error(`${stateError} (model=${modelDesc}). ${hint}`);
    }
    throw new Error(stateError);
  }
  assertCccResponseModelIdentity(session);
}

// Re-entry guard for the top-level dispatcher below. When `session.promptWithFallback`
// is attached (e.g. by `createFnAgent` at pi.ts:2012, where the rich model-swap +
// `isRetryableModelSelectionError` path lives), we want top-level callers like
// triage/executor to flow through it so missing-API-key, 401/403, rate-limit, etc.
// trigger the configured `fallbackModel`. The WeakSet prevents infinite recursion
// in case a session-attached `promptWithFallback` ever calls back into the
// top-level export with the same session.
const promptWithFallbackInFlight = new WeakSet<object>();

export async function promptWithFallback(session: AgentSession, prompt: string, options?: unknown): Promise<void> {
  const sessionWithDispatch = session as AgentSession & {
    promptWithFallback?: (prompt: string, options?: unknown) => Promise<void>;
  };
  if (
    typeof sessionWithDispatch.promptWithFallback === "function" &&
    !promptWithFallbackInFlight.has(session as unknown as object)
  ) {
    promptWithFallbackInFlight.add(session as unknown as object);
    try {
      await sessionWithDispatch.promptWithFallback(prompt, options);
      return;
    } finally {
      promptWithFallbackInFlight.delete(session as unknown as object);
    }
  }

  piLog.log(`promptWithFallback: calling session.prompt (prompt length=${prompt.length})`);
  try {
    await promptSessionAndCheck(session, prompt, options);
    piLog.log("promptWithFallback: prompt completed");
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    if (!isContextLimitError(errorMessage)) {
      piLog.error(`promptWithFallback: non-context error — propagating: ${errorMessage}`);
      throw err;
    }

    // Context limit error — attempt auto-compaction and retry once
    const promptMemoryRetry = await retryWithCompactedPromptMemory(session, prompt, options);
    if (promptMemoryRetry.recovered) {
      return;
    }
    if (promptMemoryRetry.error) {
      const retryMessage = promptMemoryRetry.error instanceof Error ? promptMemoryRetry.error.message : String(promptMemoryRetry.error);
      if (!isContextLimitError(retryMessage)) {
        throw promptMemoryRetry.error;
      }
    }

    const promptSectionRetry = await retryWithCompactedPromptSections(session, prompt, options);
    if (promptSectionRetry.recovered) {
      return;
    }
    if (promptSectionRetry.error) {
      const retryMessage = promptSectionRetry.error instanceof Error ? promptSectionRetry.error.message : String(promptSectionRetry.error);
      if (!isContextLimitError(retryMessage)) {
        throw promptSectionRetry.error;
      }
    }

    piLog.warn("promptWithFallback: context limit error — attempting auto-compaction");
    await flushMemoryBeforeSessionCompaction(session);
    const compactResult = await compactSessionContext(session);
    if (!compactResult) {
      piLog.error("promptWithFallback: compaction unavailable — propagating original error");
      throw err;
    }

    piLog.log(`promptWithFallback: compaction succeeded (${compactResult.tokensBefore} tokens) — retrying prompt`);
    try {
      await promptSessionAndCheck(session, prompt, options);
      piLog.log("promptWithFallback: prompt completed after auto-compaction");
    } catch (retryErr: unknown) {
      const retryErrorMessage = retryErr instanceof Error ? retryErr.message : String(retryErr);
      piLog.error(`promptWithFallback: retry after auto-compaction failed: ${retryErrorMessage}`);
      throw err; // Throw original error to preserve original context
    }
  }
}

/**
 * Extract a human-readable model description from an AgentSession.
 * Returns `"<provider>/<modelId>"` (e.g. `"anthropic/claude-sonnet-4-5"`)
 * or `"unknown model"` when the session has no model set.
 */
/*
FNXC:MultiShapeModelMarker 2026-07-20-08:00:
Lane logs share this formatter across pi and ACP runtimes. Pi supplies a
{provider,id} model object, while Grok/ACP sessions carry a string model plus a
lastModelDescription; accept both so dashboard-parseable provider/model markers
never degrade to `undefined/undefined`.
*/
export function describeModel(session: AgentSession): string {
  const model = (session as { model?: unknown }).model;
  if (model && typeof model === "object") {
    const { provider, id } = model as { provider?: unknown; id?: unknown };
    if (typeof provider === "string" && provider.trim() && typeof id === "string" && id.trim()) {
      return `${provider}/${id}`;
    }
  }

  const lastModelDescription = (session as { lastModelDescription?: unknown }).lastModelDescription;
  if (typeof lastModelDescription === "string" && lastModelDescription.trim()) {
    return lastModelDescription.trim();
  }

  if (typeof model === "string" && model.trim()) {
    return model.trim();
  }
  return "unknown model";
}

/**
 * FNXC:TaskLogModelThinking 2026-07-01-00:00:
 * Task-log model markers must keep the historical provider/model prefix stable while appending resolved thinking effort on the same row for operator diagnostics. Extra annotations stay parenthesized after the thinking-effort annotation so dashboard parsers can strip all suffix metadata deterministically.
 */
export function formatModelMarkerDetails(
  modelDescription: string,
  thinkingLevel?: string | null,
  annotations: string[] = [],
): string {
  const suffixes: string[] = [];
  const normalizedThinkingLevel = typeof thinkingLevel === "string" ? thinkingLevel.trim() : "";
  if (normalizedThinkingLevel) {
    suffixes.push(`thinking effort: ${normalizedThinkingLevel}`);
  }
  suffixes.push(...annotations.map((annotation) => annotation.trim()).filter(Boolean));
  if (suffixes.length === 0) return modelDescription;
  return `${modelDescription} ${suffixes.map((suffix) => `(${suffix})`).join(" ")}`;
}

/**
 * Default instructions used when calling `session.compact()` for loop recovery.
 * These guide the compaction summary to preserve essential context while
 * freeing up the context window for continued work.
 */
export const COMPACTION_FALLBACK_INSTRUCTIONS = [
  "Summarize all completed steps concisely.",
  "Preserve the current step number and any in-progress work details.",
  "Keep references to key files, decisions, and error states.",
  "Discard verbose tool output, repeated attempts, and exploration history.",
].join(" ");

const MAX_COMPACTED_PROMPT_MEMORY_CHARS = 8_000;
const MAX_COMPACTED_SUBTASK_GUIDANCE_CHARS = 1_200;
const MAX_COMPACTED_ATTACHMENTS_CHARS = 4_000;
const MAX_COMPACTED_EXISTING_SPEC_CHARS = 4_000;
const MAX_COMPACTED_TASK_PROMPT_CHARS = MAX_COMPACTED_EXISTING_SPEC_CHARS;
const MAX_COMPACTED_USER_COMMENTS_CHARS = 2_000;

function compactMarkdownMemorySection(sectionBody: string): string {
  const lines = sectionBody.split("\n");
  const kept: string[] = [];
  let used = 0;

  for (const line of lines) {
    const trimmed = line.trimEnd();
    const normalized = trimmed.trimStart();
    const isUseful =
      normalized.startsWith("##")
      || normalized.startsWith("- ")
      || normalized.startsWith("* ")
      || /^\d+\.\s/.test(normalized)
      || normalized.length === 0;

    if (!isUseful) {
      continue;
    }

    const nextLength = used + trimmed.length + 1;
    if (nextLength > MAX_COMPACTED_PROMPT_MEMORY_CHARS) {
      break;
    }

    kept.push(trimmed);
    used = nextLength;
  }

  const compacted = kept.join("\n").trim();
  if (compacted.length >= sectionBody.trim().length) {
    return sectionBody.trim();
  }

  return [
    compacted,
    "",
    `<!-- Memory compacted from ${sectionBody.length} characters to avoid context overflow. Use memory tools or the selected memory file later only if essential. -->`,
  ].join("\n").trim();
}

function compactPromptMemory(prompt: string): string | null {
  const sectionPattern = /(^|\n)(## (?:Project Memory|Agent Memory|Memory)\n\n)([\s\S]*?)(?=\n## [^#]|\n# [^#]|$)/g;
  let changed = false;
  const compactedPrompt = prompt.replace(sectionPattern, (match, prefix: string, heading: string, body: string) => {
    const trimmedBody = body.trim();
    if (trimmedBody.length <= MAX_COMPACTED_PROMPT_MEMORY_CHARS) {
      return match;
    }

    const compacted = compactMarkdownMemorySection(trimmedBody);
    if (compacted.length >= trimmedBody.length) {
      return match;
    }

    changed = true;
    return `${prefix}${heading}${compacted}`;
  });

  return changed && compactedPrompt.length < prompt.length ? compactedPrompt : null;
}

function trimSubtaskSectionBody(body: string): string {
  const paragraphs = body
    .trim()
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const rawFirstParagraph = paragraphs[0] ?? "Subtask guidance omitted for context limits.";
  const maxFirstParagraphChars = Math.max(200, MAX_COMPACTED_SUBTASK_GUIDANCE_CHARS - 200);
  const firstParagraph = rawFirstParagraph.length > maxFirstParagraphChars
    ? `${rawFirstParagraph.slice(0, maxFirstParagraphChars)}…`
    : rawFirstParagraph;
  return [
    firstParagraph,
    "",
    "Follow the project's standard subtask split rules.",
  ].join("\n");
}

function compactAttachmentSectionBody(body: string): string {
  if (body.length <= MAX_COMPACTED_ATTACHMENTS_CHARS) {
    return body.trim();
  }

  const lines = body.split("\n");
  const kept: string[] = [];
  let inFence = false;
  let fenceHasContent = false;

  for (const line of lines) {
    if (/^```/.test(line.trim())) {
      if (!inFence) {
        inFence = true;
        fenceHasContent = false;
        continue;
      }
      inFence = false;
      if (fenceHasContent) {
        kept.push("```", "_... attachment body trimmed ..._", "```");
      }
      continue;
    }

    if (inFence) {
      fenceHasContent = true;
      continue;
    }

    kept.push(line);
  }

  return kept.join("\n").trim();
}

function compactExistingSpecificationSectionBody(body: string): string {
  const trimmed = body.trim();
  if (trimmed.length <= MAX_COMPACTED_EXISTING_SPEC_CHARS) {
    return trimmed;
  }

  const head = trimmed.slice(0, Math.floor(MAX_COMPACTED_EXISTING_SPEC_CHARS / 2));
  const tail = trimmed.slice(-Math.floor(MAX_COMPACTED_EXISTING_SPEC_CHARS / 2));
  return `${head}\n\n_... existing specification middle trimmed ..._\n\n${tail}`;
}

function extractMarkdownSection(document: string, headingName: string): string {
  const heading = `## ${headingName}`;
  const start = document.indexOf(heading);
  if (start === -1) {
    return "";
  }

  const afterHeading = start + heading.length;
  const nextH2 = document.indexOf("\n## ", afterHeading);
  const nextH1 = document.indexOf("\n# ", afterHeading);
  const endCandidates = [nextH2, nextH1].filter((value) => value !== -1);
  const end = endCandidates.length > 0 ? Math.min(...endCandidates) : document.length;

  return document.slice(start, end).trim();
}

function compactTaskPromptStepsSection(section: string): string {
  const stepTitles = Array.from(section.matchAll(/^### Step \d+:.*$/gm), (match) => match[0].trim());
  if (stepTitles.length === 0) {
    return section.trim();
  }

  return [
    "## Steps",
    ...stepTitles,
    "",
    "_... step checklist details trimmed for context limits ..._",
  ].join("\n").trim();
}

function truncateCompactedSection(section: string, maxChars: number, label: string): string {
  const trimmed = section.trim();
  if (!trimmed || trimmed.length <= maxChars) {
    return trimmed;
  }

  const marker = `_... ${label} trimmed for context limits ..._`;
  const headBudget = Math.max(200, maxChars - marker.length - 2);
  return [
    `${trimmed.slice(0, headBudget).trimEnd()}…`,
    "",
    marker,
  ].join("\n").trim();
}

function compactTaskPromptSectionBody(body: string): string {
  const trimmed = body.trim();
  if (trimmed.length <= MAX_COMPACTED_TASK_PROMPT_CHARS) {
    return trimmed;
  }

  const fencedMatch = /^```markdown\s*\n([\s\S]*?)\n```$/m.exec(trimmed);
  const promptContent = fencedMatch ? fencedMatch[1].trim() : trimmed;
  const firstSectionIndex = promptContent.indexOf("\n## ");
  const preamble = (firstSectionIndex === -1 ? promptContent : promptContent.slice(0, firstSectionIndex)).trim();
  const missionSection = extractMarkdownSection(promptContent, "Mission");
  const dependenciesSection = extractMarkdownSection(promptContent, "Dependencies");
  const fileScopeSection = extractMarkdownSection(promptContent, "File Scope");
  const stepsSection = compactTaskPromptStepsSection(extractMarkdownSection(promptContent, "Steps"));

  const compactedContent = [
    truncateCompactedSection(preamble, 400, "task header"),
    truncateCompactedSection(missionSection, 900, "mission"),
    truncateCompactedSection(dependenciesSection, 500, "dependencies"),
    truncateCompactedSection(fileScopeSection, 1_000, "file scope"),
    truncateCompactedSection(stepsSection, 1_200, "steps outline"),
    "_... remaining PROMPT.md sections trimmed for context limits ..._",
  ].filter(Boolean).join("\n\n").trim();

  const narrowedContent = compactedContent.length <= MAX_COMPACTED_TASK_PROMPT_CHARS
    ? compactedContent
    : compactExistingSpecificationSectionBody(compactedContent);
  const finalContent = fencedMatch ? `\`\`\`markdown\n${narrowedContent}\n\`\`\`` : narrowedContent;

  return finalContent.length < trimmed.length ? finalContent : compactExistingSpecificationSectionBody(trimmed);
}

function compactUserCommentsSectionBody(body: string): string {
  const trimmed = body.trim();
  if (trimmed.length <= MAX_COMPACTED_USER_COMMENTS_CHARS) {
    return trimmed;
  }

  const lines = trimmed.split("\n");
  const commentLines = lines.filter((line) => /^- \*\*\[[^\]]+\]\*\*/.test(line));
  const staticLines = lines.filter((line) => !/^- \*\*\[[^\]]+\]\*\*/.test(line));
  const sortedComments = [...commentLines].sort((a, b) => {
    const aDate = a.match(/^- \*\*\[([^\]]+)\]\*\*/)?.[1] ?? "";
    const bDate = b.match(/^- \*\*\[([^\]]+)\]\*\*/)?.[1] ?? "";
    return bDate.localeCompare(aDate);
  });

  const kept: string[] = [];
  let used = staticLines.join("\n").length;
  for (const line of sortedComments) {
    const next = used + line.length + 1;
    if (next > MAX_COMPACTED_USER_COMMENTS_CHARS) {
      break;
    }
    kept.push(line);
    used = next;
  }

  const trimmedCount = Math.max(0, commentLines.length - kept.length);
  return [
    ...staticLines,
    "",
    ...kept,
    ...(trimmedCount > 0 ? ["", `_... ${trimmedCount} earlier comments trimmed ..._`] : []),
  ].join("\n").trim();
}

function compactLargePromptSections(prompt: string): string | null {
  const sectionPattern = /(^|\n)(## (?:Subtask Consideration|Subtask Breakdown Requested|Attachments|Existing Specification|Task PROMPT\.md|User Comments)\n)((?:\n*```markdown[\s\S]*?\n```|[\s\S]*?))(?=\n## [^#]|\n# [^#]|$)/g;
  let changed = false;

  const compactedPrompt = prompt.replace(sectionPattern, (match, prefix: string, heading: string, body: string) => {
    const headingName = heading.trim().replace(/^##\s+/, "");
    const trimmedBody = body.trim();

    const maxByHeading: Record<string, number> = {
      "Subtask Consideration": MAX_COMPACTED_SUBTASK_GUIDANCE_CHARS,
      "Subtask Breakdown Requested": MAX_COMPACTED_SUBTASK_GUIDANCE_CHARS,
      Attachments: MAX_COMPACTED_ATTACHMENTS_CHARS,
      "Existing Specification": MAX_COMPACTED_EXISTING_SPEC_CHARS,
      "Task PROMPT.md": MAX_COMPACTED_TASK_PROMPT_CHARS,
      "User Comments": MAX_COMPACTED_USER_COMMENTS_CHARS,
    };

    const maxChars = maxByHeading[headingName] ?? MAX_COMPACTED_PROMPT_MEMORY_CHARS;
    if (trimmedBody.length <= maxChars) {
      return match;
    }

    let compactedBody = trimmedBody;
    if (headingName === "Subtask Consideration" || headingName === "Subtask Breakdown Requested") {
      compactedBody = trimSubtaskSectionBody(trimmedBody);
    } else if (headingName === "Attachments") {
      compactedBody = compactAttachmentSectionBody(trimmedBody);
    } else if (headingName === "Existing Specification") {
      compactedBody = compactExistingSpecificationSectionBody(trimmedBody);
    } else if (headingName === "Task PROMPT.md") {
      compactedBody = compactTaskPromptSectionBody(trimmedBody);
    } else if (headingName === "User Comments") {
      compactedBody = compactUserCommentsSectionBody(trimmedBody);
    }

    const finalBody = [
      compactedBody,
      "",
      `<!-- Section trimmed from ${trimmedBody.length} characters to fit context window. -->`,
    ].join("\n").trim();

    if (finalBody.length >= trimmedBody.length) {
      return match;
    }

    changed = true;
    return `${prefix}${heading}${finalBody}`;
  });

  return changed && compactedPrompt.length < prompt.length ? compactedPrompt : null;
}

export const __testOnlyPromptCompaction = {
  compactLargePromptSections,
};

async function retryWithCompactedPromptMemory(
  session: AgentSession,
  prompt: string,
  options?: unknown,
): Promise<{ recovered: boolean; error?: unknown }> {
  const compactedPrompt = compactPromptMemory(prompt);
  if (!compactedPrompt) {
    return { recovered: false };
  }

  piLog.log(
    `promptWithFallback: retrying with compacted prompt memory (${prompt.length} → ${compactedPrompt.length} chars)`,
  );

  try {
    await promptSessionAndCheck(session, compactedPrompt, options);
    piLog.log("promptWithFallback: prompt completed after prompt-memory compaction");
    return { recovered: true };
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    piLog.error(`promptWithFallback: retry after prompt-memory compaction failed: ${errorMessage}`);
    return { recovered: false, error: err };
  }
}

async function retryWithCompactedPromptSections(
  session: AgentSession,
  prompt: string,
  options?: unknown,
): Promise<{ recovered: boolean; error?: unknown }> {
  const compactedPrompt = compactLargePromptSections(prompt);
  if (!compactedPrompt) {
    return { recovered: false };
  }

  piLog.log(
    `promptWithFallback: retrying with compacted prompt sections (${prompt.length} → ${compactedPrompt.length} chars)`,
  );

  try {
    await promptSessionAndCheck(session, compactedPrompt, options);
    piLog.log("promptWithFallback: prompt completed after section compaction");
    return { recovered: true };
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    piLog.error(`promptWithFallback: retry after section compaction failed: ${errorMessage}`);
    return { recovered: false, error: err };
  }
}

async function flushMemoryBeforeSessionCompaction(session: AgentSession): Promise<void> {
  if ((session as any).__fusionMemoryAppendAvailable !== true) {
    return;
  }

  const flushPrompt = [
    "Before context compaction, preserve only unresolved durable memory if needed.",
    "If fn_memory_append is available and you learned reusable project decisions/conventions/pitfalls/open loops or private operating context that is not already saved, append it now.",
    "Use scope=\"project\" for shared workspace knowledge and scope=\"agent\" for private operating context.",
    "Use layer=\"long-term\" for durable facts and layer=\"daily\" for running notes/open loops.",
    "If there is nothing durable to save, reply exactly: NONE.",
  ].join("\n");

  try {
    await promptSessionAndCheck(session, flushPrompt);
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    piLog.warn(`promptWithFallback: memory flush before compaction skipped: ${errorMessage}`);
  }
}

/**
 * Compact an agent session's context to free up the context window.
 *
 * Uses the SDK's native `session.compact()` method when available (the
 * preferred path — it produces structured, LLM-generated summaries).
 *
 * @param session — The agent session to compact
 * @param customInstructions — Optional instructions for the compaction summary.
 *   When not provided, uses COMPACTION_FALLBACK_INSTRUCTIONS.
 * @returns The compaction result with summary and token metrics, or null if
 *   compaction was not available or failed.
 */
export async function compactSessionContext(
  session: AgentSession,
  customInstructions?: string,
): Promise<{ summary: string; tokensBefore: number } | null> {
  const instructions = customInstructions ?? COMPACTION_FALLBACK_INSTRUCTIONS;

  // Check if session.compact is available (runtime capability detection)
  if (typeof (session as any).compact !== "function") {
    return null;
  }

  try {
    const result = await (session as any).compact(instructions);
    if (result && typeof result === "object") {
      return {
        summary: result.summary ?? "",
        tokensBefore: result.tokensBefore ?? 0,
      };
    }
    return null;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    piLog.warn(`Context compaction failed (will fall through to kill/requeue): ${msg}`);
    return null;
  }
}

export interface FallbackModelUsedPayload {
  primaryModel: string;
  fallbackModel: string;
  triggerPoint: "session-creation" | "prompt-time";
  taskId?: string;
  taskTitle?: string;
  timestamp?: string;
  failureCategory?: "authentication" | "rate-limit" | "model-selection" | "provider-error";
}

export class ModelFallbackExhaustedError extends Error {
  readonly primaryModel: string;
  readonly fallbackModel?: string;
  readonly triggerPoint: "session-creation" | "prompt-time";
  readonly attempts: number;
  readonly underlyingReason: string;

  constructor(input: {
    primaryModel: string;
    fallbackModel?: string;
    triggerPoint: "session-creation" | "prompt-time";
    attempts: number;
    underlyingReason: string;
  }) {
    const fallbackClause = input.fallbackModel ? `, fallback ${input.fallbackModel}` : ", no fallback configured";
    super(
      `Unable to select a usable model after ${input.attempts} attempt${input.attempts === 1 ? "" : "s"} `
      + `(primary ${input.primaryModel}${fallbackClause}, trigger: ${input.triggerPoint}): ${input.underlyingReason}`,
    );
    this.name = "ModelFallbackExhaustedError";
    this.primaryModel = input.primaryModel;
    this.fallbackModel = input.fallbackModel;
    this.triggerPoint = input.triggerPoint;
    this.attempts = input.attempts;
    this.underlyingReason = input.underlyingReason;
  }
}

export type BuiltinWebToolName = "WebSearch" | "WebFetch";

export interface AgentOptions {
  cwd: string;
  systemPrompt: string;
  /** Structured prompt layers for cross-session caching. When provided,
   *  the stable layer is used as systemPromptOverride and the dynamic
   *  layer as appendSystemPromptOverride. Falls back to systemPrompt
   *  when not provided. */
  systemPromptLayers?: SystemPromptLayers;
  tools?: "coding" | "readonly";
  customTools?: ToolDefinition[];
  /*
  FNXC:MergeQueue 2026-07-15-11:08:
  Merger sessions must not load host @runfusion/fusion extension tools. Extension fn_task_show boots a second PostgreSQL TaskStore (createTaskStoreForBackend) inside the engine process and can hang indefinitely without a tool timeout, wedging the single-flight merge pump (observed FN-7956).
  */
  /** Lane purpose for host-extension / tooling policy (e.g. "merger", "executor"). */
  sessionPurpose?: string;
  /**
   * Optional resolved tool-name allowlist. Undefined preserves the selected tool mode; an empty array deliberately exposes no matched tools.
   *
   * FNXC:AutomationTools 2026-06-26-00:00:
   * Automation AI steps can narrow coding sessions by tool name while legacy steps keep all tools. Normalize names case-insensitively at the engine boundary so dashboard labels like "Read" match pi tool names like "read".
   */
  toolsAllowlist?: string[];
  /** Optional allowlist of builtin runtime web tools to keep enabled. */
  builtinToolsAllowlist?: BuiltinWebToolName[];
  cccCampaignPhaseToolPolicy?: {
    readOnlyToolNames: readonly string[];
    approvedMcpDiscoveryTools?: readonly ApprovedMcpDiscoveryTool[];
    exemptToolNames?: readonly string[];
    maxReadOnlyToolCallsBeforeGuidance: number;
    maxReadOnlyToolCallsBeforeRefusal: number;
    guidanceMessage: string;
    refusalMessage: string;
    onApprovedMcpDiscoveryToolCall?: (
      toolName: string,
      params: Record<string, unknown> | undefined,
    ) => void;
    currentPhase?: () => string | undefined;
    completionSignalOnly?: () => boolean;
    signalOnlyRefusalMessage?: string;
    onSignalOnlyViolation?: (toolName: string) => void;
    worktreePath?: string;
    allowedWriteRoots?: readonly string[];
    capturePotentialMutationBaseline?: () => Promise<unknown>;
    onPotentialMutationSettled?: (
      toolName: string,
      params: Record<string, unknown> | undefined,
      baseline: unknown,
      result: unknown,
    ) => Promise<Readonly<{
      violation?: Readonly<{
        message: string;
        details?: Record<string, unknown>;
      }>;
    }>>;
    onPotentialMutationCompleted?: (
      toolName: string,
      params: Record<string, unknown> | undefined,
    ) => Promise<boolean>;
  };
  onText?: (delta: string) => void;
  onThinking?: (delta: string) => void;
  onToolStart?: (name: string, args?: Record<string, unknown>) => void;
  onToolEnd?: (name: string, isError: boolean, result?: unknown) => void;
  /** Default model provider (e.g. "anthropic"). Used with `defaultModelId` to select a specific model. */
  defaultProvider?: string;
  /** Default model ID within the provider (e.g. "claude-sonnet-4-5"). Used with `defaultProvider`. */
  defaultModelId?: string;
  /** Optional fallback model provider used when the primary selected model hits
   *  a retryable provider-side failure such as rate limiting or overload. */
  fallbackProvider?: string;
  /** Optional fallback model ID used with `fallbackProvider`. */
  fallbackModelId?: string;
  /**
   * FNXC:Settings-ThinkingLevel 2026-07-10-00:00:
   * Fallback model swaps must honor the fallback model's configured thinking level while preserving the lane/default thinking level when no fallback-specific value is set.
   */
  fallbackThinkingLevel?: string;
  /** Default thinking effort level (e.g. "medium", "high"). When provided, sets the session's thinking level after creation. */
  defaultThinkingLevel?: string;
  /** Optional pre-configured SessionManager. When provided, the agent session
   *  uses this instead of creating an in-memory session. Pass a file-based
   *  SessionManager to enable session persistence and pause/resume. */
  sessionManager?: SessionManager;
  /** Optional skill selection context. When provided, the agent session's
   *  skills are filtered according to project execution settings and any
   *  caller-requested skill names. Omit to use default skill discovery
   *  (all discovered skills included). */
  skillSelection?: SkillSelectionContext;
  /** Convenience: skill names to include in the session. When provided
   *  (and `skillSelection` is not), auto-constructs a SkillSelectionContext
   *  from the cwd and these names. Ignored when `skillSelection` is set. */
  skills?: string[];
  /** Extra directories to scan for skills (each holding `<id>/SKILL.md`), in
   *  addition to the default cwd/agent-dir roots. Forwarded to the resource
   *  loader so callers (e.g. plugins that install skills to a private dir) can
   *  make `skills`/`skillSelection` names discoverable in the live session. */
  additionalSkillPaths?: string[];
  /**
   * Resolved/materialized MCP servers for the session. The runtime-support guard
   * below decides whether to forward or skip them without logging contents.
   */
  mcpServers?: ResolvedMcpServerDefinition[];
  /**
   * Allow connected MCP session tools through the read-only custom-tool filter.
   * Defaults to false so validators/read-only helpers do not inherit arbitrary external tools.
   */
  allowMcpToolsInReadonly?: boolean;
  /** Test seam for MCP session tools; production uses the SDK client/transport factories. */
  mcpClientFactory?: McpClientFactory;
  /** Test seam for MCP retry timing. */
  mcpBootstrapRetryDelayMs?: number;
  /** Explicit ccc-fusion child profile; all other profiles preserve existing MCP behavior. */
  profile?: string;
  /** Caller-supplied structural readiness outcome for ccc-fusion child boundaries. */
  subscriptionReady?: true;
  /** Durable receipt store for actual ccc custom-tool effects. */
  cccEffectReceiptStore?: CccEffectReceiptStore;
  /** Stable durable session identity used by the effect receipt contract. */
  cccEffectReceiptSessionId?: string;
  /** Durable controller-generation fence supplied by the owning runtime. */
  cccEffectReceiptControllerToken?: string;
  /** Optional ccc-fusion provider-attempt admission controller supplied by the owning runtime. */
  cccProviderAttemptBinding?: CccProviderAttemptBinding<CccProviderAttemptViewScope>;
  /** Late-bound durable ownership selected from PI's final offered-tool boundary. */
  cccEffectReceiptBinder?: CccEffectReceiptBinder;
  /** Task retries share one incomplete durable turn until their owner settles it. */
  cccEffectReceiptKeepTurnOpen?: boolean;
  /** Optional task-scoped env injected into this session's subprocess tools only. */
  taskEnv?: NodeJS.ProcessEnv;
  /** Last-chance abort hook fired immediately before `createAgentSession`.
   *  See `AgentRuntimeOptions.beforeSpawnSession`. */
  beforeSpawnSession?: () => Promise<void> | void;
  /** Callback fired when runtime falls back from primary model to fallback model. */
  onFallbackModelUsed?: (payload: FallbackModelUsedPayload) => Promise<void> | void;
  /** Optional task context for fallback notifications. */
  taskId?: string;
  taskTitle?: string;
  actionGateContext?: AgentActionGateContext;
  /** Permanent-agent action gating context forwarded by runtime/session helpers. */
  permanentAgentGating?: PermanentAgentGatingContext;
}

/**
 * Map a user-facing custom-provider `apiType` to the pi-ai api-registry key.
 *
 * FNXC:CustomProviders 2026-06-21-13:45:
 * Every arm must return a key that pi-ai's api-registry actually registers
 * (see @earendil-works/pi-ai register-builtins). `anthropic-compatible` resolves
 * to "anthropic-messages" — the key the Anthropic Messages API is registered
 * under. The bare "anthropic" key is never registered, so returning it let a
 * provider register but threw "No API provider registered for api: anthropic"
 * the moment a task tried to stream.
 *
 * @param apiType - the custom provider's declared compatibility type.
 * @returns the registered pi-ai api key to stream against.
 */
function resolveCustomProviderApiType(apiType: string): "anthropic-messages" | "openai-responses" | "openai-completions" {
  if (apiType === "anthropic-compatible") {
    return "anthropic-messages";
  }
  if (apiType === "openai-responses") {
    return "openai-responses";
  }
  return "openai-completions";
}

function resolveConfiguredModel(
  modelRegistry: ModelRegistry,
  kind: "primary" | "fallback",
  provider?: string,
  modelId?: string,
  profile?: string,
) {
  if (!provider || !modelId) {
    return undefined;
  }

  const model = modelRegistry.find(provider, modelId);
  if (model) {
    return model;
  }

  /*
  FNXC:CCCTransport 2026-07-23-15:45:
  The ccc-fusion profile is a frozen custom-provider route: its configured
  provider/model pair is the wire identity. Never synthesize an alias from the
  provider's first model, because that silently changes the requested route
  while retaining an unrelated base model. Other profiles keep the pi CLI's
  permissive unknown-model behavior for providers such as OpenRouter.
  */
  const providerModels = modelRegistry.getAll().filter((m) => m.provider === provider);
  if (profile !== CCC_FUSION_PROFILE && providerModels.length > 0) {
    const baseModel = providerModels[0]!;
    piLog.warn(`${kind} model ${provider}/${modelId} not in registry; using provider base model as template`);
    return { ...baseModel, id: modelId, name: modelId };
  }

  throw new Error(
    `Configured model ${provider}/${modelId} (${kind} selection) was not found in the pi model registry. `
    + "If this model comes from a custom provider, verify Settings → Custom Providers (stored in ~/.fusion/settings.json) includes this provider/model, "
    + "or choose an available model from /api/models.",
  );
}

export function isRetryableModelSelectionError(message: string): boolean {
  // Codex ChatGPT-account auth-tier model incompatibility: the model is valid
  // but not available for the current auth tier. This is a model-selection
  // problem — a configured fallback model may work. Treat as retryable so the
  // fallback path is tried once (the `usingFallback` guard prevents infinite
  // swaps).
  if (isModelAuthTierIncompatibilityError(message)) {
    return true;
  }

  // An unsupported message-role rejection (e.g. a reasoning model sending the
  // "developer" system role to a provider that only accepts
  // system/user/assistant/tool) is fundamentally a model+provider
  // compatibility problem. Treat it as a model-selection error so a configured
  // fallback model is tried once before the task is marked failed. The
  // `usingFallback` guard upstream keeps this to a single swap, so an
  // incompatible fallback fails terminally rather than looping.
  if (isUnsupportedMessageRoleError(message)) {
    return true;
  }
  /*
   * FNXC:ModelFallback 2026-07-01-16:42:
   * Prompt-time provider 404s for a selected model, including Anthropic's sparse `not_found_error` for Claude Sonnet 5 account/surface gaps, must enter the same single-swap fallback path as auth-tier and role-compatibility failures. Generic 404s remain excluded by the classifier.
   */
  if (isProviderModelNotFoundError(message)) {
    return true;
  }
  /*
   * FNXC:ModelFallback 2026-07-16-11:00:
   * A provider whose credential fails to resolve at prompt time surfaces from pi-ai as `Provider is not configured: <provider>` (ModelsError code "auth"). This is a provider/credential-availability problem a configured fallback model on a DIFFERENT provider can recover from, so treat it as retryable and enter the single-swap fallback path. Previously this string matched none of the substrings below, so a mis-resolved primary provider hard-failed the task instead of falling back. The `usingFallback` guard upstream keeps it to one swap.
   */
  const normalized = message.toLowerCase();
  return normalized.includes("not configured")
    || normalized.includes("rate limit")
    || normalized.includes("too many requests")
    || normalized.includes("429")
    || normalized.includes("401")
    || normalized.includes("403")
    || normalized.includes("unauthorized")
    || normalized.includes("forbidden")
    || normalized.includes("authentication")
    || normalized.includes("invalid api key")
    || normalized.includes("invalid key")
    || normalized.includes("api key")
    || normalized.includes("overloaded")
    || normalized.includes("quota")
    || normalized.includes("capacity")
    || normalized.includes("temporarily unavailable")
    || normalized.includes("invalid temperature");
}

interface PackageManagerSettingsView {
  getGlobalSettings(): Record<string, any>;
  getProjectSettings(): Record<string, any>;
  getNpmCommand(): string[] | undefined;
  isProjectTrusted(): boolean;
}

function readJsonObject(path: string): Record<string, any> {
  if (!existsSync(path)) {
    return {};
  }

  try {
    const parsed = JSON.parse(readFileSync(path, "utf-8"));
    return parsed && typeof parsed === "object" ? parsed as Record<string, any> : {};
  } catch {
    return {};
  }
}

/*
FNXC:ProviderAuth 2026-07-01-14:55:
Anthropic has three independent execution surfaces with NO runtime rerouting: direct OAuth and raw API key both run on pi-ai's built-in `anthropic` provider (OAuth → `/v1` with Claude Code impersonation; raw key → x-api-key), and explicit `pi-claude-cli/<model>` runs the vendored CLI. Do NOT register or route through an `/v1`-based `anthropic-subscription` provider — that reroute reintroduced the #1857 regression (FN-7391/FN-7396).
*/

function normalizeSessionHistoryEntries(sessionManager: SessionManagerLike): void {
  const entries = sessionManager.fileEntries;
  if (!Array.isArray(entries) || entries.length === 0) {
    return;
  }

  let changed = false;
  for (const entry of entries) {
    if (entry?.type !== "message" || !entry.message || typeof entry.message !== "object") {
      continue;
    }
    const role = entry.message.role;
    if (role !== "assistant" && role !== "toolResult") {
      continue;
    }
    if (!("content" in entry.message)) {
      entry.message.content = [];
      changed = true;
    }
  }

  if (changed) {
    sessionManager._rewriteFile?.();
  }
}

function normalizeAssistantOrToolResultMessage(message: unknown): message is Record<string, unknown> {
  if (!message || typeof message !== "object") {
    return false;
  }

  const role = (message as Record<string, unknown>).role;
  if (role !== "assistant" && role !== "toolResult" && role !== "user") {
    return false;
  }

  const obj = message as Record<string, unknown>;
  // `user` messages may carry content as a string (plain prompt) — leave those alone.
  // For any other shape (undefined, null, object, etc.) coerce to an empty array so
  // pi-coding-agent's _getUserMessageText (content.filter(...)) can't crash.
  if (role === "user") {
    if (typeof obj.content !== "string" && !Array.isArray(obj.content)) {
      obj.content = [];
    }
    return true;
  }

  if (!Array.isArray(obj.content)) {
    obj.content = [];
  }
  return true;
}

function syncNormalizedMessageIntoAgentState(session: AgentToolHookSession, message: Record<string, unknown>): void {
  const messages = session.agent?.state?.messages;
  if (!Array.isArray(messages) || messages.length === 0) {
    return;
  }

  for (let i = messages.length - 1; i >= 0; i--) {
    const candidate = messages[i];
    if (!candidate || typeof candidate !== "object") {
      continue;
    }
    if (candidate === message) {
      normalizeAssistantOrToolResultMessage(candidate);
      return;
    }

    if (candidate.role !== message.role) {
      continue;
    }

    if (candidate.role === "toolResult") {
      if (candidate.toolCallId === message.toolCallId && candidate.toolName === message.toolName) {
        normalizeAssistantOrToolResultMessage(candidate);
        return;
      }
      continue;
    }

    if (candidate.timestamp === message.timestamp) {
      normalizeAssistantOrToolResultMessage(candidate);
      return;
    }
  }
}

function installToolResultContentGuard(session: AgentToolHookSession): void {
  if (session.__fusionToolResultGuardInstalled || !session.agent?.afterToolCall) {
    return;
  }

  const originalAfterToolCall = session.agent.afterToolCall.bind(session.agent) as any;
  (session.agent as any).afterToolCall = async (payload: ToolHookPayload) => {
    const hookResult = await originalAfterToolCall(payload);
    if (!hookResult || typeof hookResult !== "object") {
      return hookResult;
    }

    const content = hookResult.content ?? payload.result?.content ?? [];
    return {
      content: Array.isArray(content) ? content : [],
      details: hookResult.details ?? payload.result?.details,
      isError: hookResult.isError ?? payload.isError,
    };
  };
  session.__fusionToolResultGuardInstalled = true;
}

function installMessageContentGuard(session: AgentToolHookSession, sessionManager: SessionManagerLike): void {
  if (session.__fusionMessageContentGuardInstalled) {
    return;
  }

  // Sweep any pre-existing state.messages (e.g. restored from a session file)
  // so messages with malformed content can't crash pi-coding-agent's
  // _getUserMessageText / similar array traversals before our event hooks fire.
  const existingMessages = session.agent?.state?.messages;
  if (Array.isArray(existingMessages)) {
    for (const candidate of existingMessages) {
      normalizeAssistantOrToolResultMessage(candidate);
    }
  }

  if (typeof session.subscribe === "function") {
    session.subscribe((event: unknown) => {
      if (!event || typeof event !== "object" || (event as { type?: string }).type !== "message_end") {
        return;
      }

      const message = (event as { message?: unknown }).message;
      if (!normalizeAssistantOrToolResultMessage(message)) {
        return;
      }

      syncNormalizedMessageIntoAgentState(session, message);
    });
  }

  if (typeof sessionManager.appendMessage === "function") {
    const originalAppendMessage = sessionManager.appendMessage.bind(sessionManager);
    sessionManager.appendMessage = (message: Record<string, unknown>) => {
      normalizeAssistantOrToolResultMessage(message);
      syncNormalizedMessageIntoAgentState(session, message);
      return originalAppendMessage(message);
    };
  }

  session.__fusionMessageContentGuardInstalled = true;
}

function hasPackageManagerSettings(settings: Record<string, any>): boolean {
  return Array.isArray(settings.packages) || Array.isArray(settings.npmCommand);
}

function siblingAgentDir(agentDir: string, siblingRoot: ".fusion" | ".pi"): string | undefined {
  if (basename(agentDir) !== "agent") {
    return undefined;
  }
  return join(dirname(dirname(agentDir)), siblingRoot, "agent");
}

export function createReadOnlyPiSettingsView(cwd: string, agentDir: string): PackageManagerSettingsView {
  const projectRoot = resolvePiExtensionProjectRoot(cwd);
  const fusionAgentDir = agentDir.includes(`${join(".fusion", "agent")}`)
    ? agentDir
    : siblingAgentDir(agentDir, ".fusion");
  const legacyAgentDir = agentDir.includes(`${join(".pi", "agent")}`)
    ? agentDir
    : siblingAgentDir(agentDir, ".pi");
  const legacyGlobalSettings = legacyAgentDir ? readJsonObject(join(legacyAgentDir, "settings.json")) : {};
  const fusionGlobalSettings = fusionAgentDir ? readJsonObject(join(fusionAgentDir, "settings.json")) : {};
  const directGlobalSettings = readJsonObject(join(agentDir, "settings.json"));
  const globalSettings = { ...legacyGlobalSettings, ...directGlobalSettings, ...fusionGlobalSettings };
  const fusionProjectSettings = readJsonObject(join(projectRoot, ".fusion", "settings.json"));
  const mergedSettings = { ...globalSettings, ...fusionProjectSettings };

  return {
    getGlobalSettings: () => structuredClone(globalSettings),
    getProjectSettings: () => structuredClone(fusionProjectSettings),
    getNpmCommand: () => Array.isArray(mergedSettings.npmCommand)
      ? [...mergedSettings.npmCommand]
      : undefined,
    // Pi's SettingsManager defaults projects to trusted. Fusion workspaces are
    // user-owned, so preserve pre-upgrade behavior and keep project-scoped
    // .fusion resources loadable through the read-only settings view.
    isProjectTrusted: () => true,
  };
}

function getPackageManagerAgentDir(): string {
  const fusionAgentDir = getFusionAgentDir();
  const legacyAgentDir = getLegacyPiAgentDir();
  const fusionSettings = readJsonObject(join(fusionAgentDir, "settings.json"));
  const legacySettings = readJsonObject(join(legacyAgentDir, "settings.json"));

  if (hasPackageManagerSettings(fusionSettings) || !existsSync(legacyAgentDir)) {
    return fusionAgentDir;
  }
  if (hasPackageManagerSettings(legacySettings)) {
    return legacyAgentDir;
  }
  return existsSync(fusionAgentDir) ? fusionAgentDir : legacyAgentDir;
}

/**
 * Resolve the absolute path to Fusion's vendored `@fusion/pi-claude-cli`
 * extension entry. Used by `registerExtensionProviders` to ensure the fork
 * always wins over any externally-installed `pi-claude-cli`.
 *
 * Returns null when the vendored package isn't available (e.g. someone
 * embedded `@fusion/engine` standalone without bundling the fork) — callers
 * should treat that as "no override needed, leave external paths alone".
 */
function resolveVendoredClaudeCliEntry(): string | null {
  try {
    const require_ = createRequire(import.meta.url);
    const pkgJsonPath = require_.resolve("@fusion/pi-claude-cli/package.json");
    const pkgJson = JSON.parse(readFileSync(pkgJsonPath, "utf-8")) as {
      pi?: { extensions?: unknown };
    };
    const extensions = pkgJson.pi?.extensions;
    if (!Array.isArray(extensions) || extensions.length === 0) return null;
    const entry = extensions[0];
    if (typeof entry !== "string" || entry.length === 0) return null;
    const path = resolve(dirname(pkgJsonPath), entry);
    return existsSync(path) ? path : null;
  } catch {
    return null;
  }
}

/**
 * Resolve the absolute path to Fusion's vendored `@fusion/droid-cli`
 * extension entry. Used by `registerExtensionProviders` to ensure the
 * vendored extension always wins over any externally-installed `droid-cli`.
 */
function resolveVendoredDroidCliEntry(): string | null {
  try {
    const require_ = createRequire(import.meta.url);
    const pkgJsonPath = require_.resolve("@fusion/droid-cli/package.json");
    const pkgJson = JSON.parse(readFileSync(pkgJsonPath, "utf-8")) as {
      pi?: { extensions?: unknown };
    };
    const extensions = pkgJson.pi?.extensions;
    if (!Array.isArray(extensions) || extensions.length === 0) return null;
    const entry = extensions[0];
    if (typeof entry !== "string" || entry.length === 0) return null;
    const path = resolve(dirname(pkgJsonPath), entry);
    return existsSync(path) ? path : null;
  } catch {
    return null;
  }
}

async function registerExtensionProviders(cwd: string, modelRegistry: ModelRegistry): Promise<void> {
  registerBuiltInZaiProvider(modelRegistry, (message) => extensionsLog.warn(message));
  registerBuiltInGrokProvider(modelRegistry, (message) => extensionsLog.warn(message));

  try {
    const agentDir = getPackageManagerAgentDir();
    const settingsView = createReadOnlyPiSettingsView(cwd, agentDir);

    // Route A enable (experimental, DEFAULT ON): translate
    // experimentalFeatures.claudeCliAcp into the FUSION_CLAUDE_ACP dispatch the
    // pi-claude-cli provider reads. Still fail-closed — with no bridge path
    // published (acp-runtime plugin absent), the provider falls back to `-p`.
    applyClaudeAcpEnable(settingsView.getGlobalSettings() as Record<string, unknown>);

    const packageManager = new DefaultPackageManager({
      cwd,
      agentDir,
      settingsManager: settingsView as any,
    });
    const resolvedPaths = await packageManager.resolve();
    const packageExtensionPaths = resolvedPaths.extensions
      .filter((resource) => resource.enabled)
      .map((resource) => resource.path);

    // Always prefer Fusion's vendored `@fusion/pi-claude-cli` over any external
    // `pi-claude-cli` install (e.g. a global `npm install -g pi-claude-cli`,
    // or `npm:pi-claude-cli` in agent settings). Upstream has known timing
    // and once-and-lock MCP-config bugs that we fix in the fork; loading both
    // also produces unpredictable provider-registration winners.
    const vendoredClaudeCli = resolveVendoredClaudeCliEntry();
    const reconciledPaths = reconcileClaudeCliPaths(
      [...getEnabledPiExtensionPaths(cwd), ...packageExtensionPaths],
      vendoredClaudeCli,
    );

    // Prefer Fusion's vendored `@fusion/droid-cli` over any external
    // `droid-cli` install. Side-by-side loading of two extensions that
    // register the same provider name produces unpredictable winners.
    const vendoredDroidCli = resolveVendoredDroidCliEntry();
    const doubleReconciledPaths = reconcileDroidCliPaths(
      reconciledPaths,
      vendoredDroidCli,
    );

    const extensionsResult = await discoverAndLoadExtensions(
      doubleReconciledPaths,
      cwd,
      join(resolvePiExtensionProjectRoot(cwd), ".fusion", "disabled-auto-extension-discovery"),
    );

    for (const { path, error } of extensionsResult.errors) {
      extensionsLog.warn(`Failed to load ${path}: ${error}`);
    }

    for (const { name, config, extensionPath } of extensionsResult.runtime.pendingProviderRegistrations) {
      try {
        modelRegistry.registerProvider(name, config);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        extensionsLog.warn(`Failed to register provider from ${extensionPath}: ${message}`);
      }
    }

    extensionsResult.runtime.pendingProviderRegistrations = [];
    mergeBuiltInZaiProviderModels(modelRegistry, (message) => extensionsLog.warn(message));
    mergeBuiltInGrokProviderModels(modelRegistry, (message) => extensionsLog.warn(message));
    /*
    FNXC:ModelRegistry 2026-07-21-17:15:
    Bound post-extension refresh so a hung catalog fetch cannot stall agent session setup.
    */
    await refreshFusionModelRegistry(modelRegistry, {
      log: (message) => extensionsLog.warn(message),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    extensionsLog.error(`Failed to discover extensions: ${message}`);
    createExtensionRuntime();
    await refreshFusionModelRegistry(modelRegistry, {
      log: (message) => extensionsLog.warn(message),
    });
  }
}

// ── Worktree Path Boundary Helpers ──────────────────────────────────────────

export { getProjectRootFromWorktree };

async function isRegisteredGitWorktree(projectRoot: string, worktreePath: string): Promise<boolean> {
  try {
    const { stdout } = await execAsync("git worktree list --porcelain", {
      cwd: projectRoot,
      encoding: "utf-8",
    });
    const resolvedWorktree = normalizeExistingPathForGitComparison(worktreePath);
    return stdout.split("\n").some((line) =>
      line.startsWith("worktree ") && normalizeExistingPathForGitComparison(line.slice("worktree ".length)) === resolvedWorktree
    );
  } catch {
    return false;
  }
}

function normalizeExistingPathForGitComparison(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    return resolve(path);
  }
}

function normalizePathWithExistingAncestorForComparison(path: string): string {
  let existingAncestor = resolve(path);
  const missingSegments: string[] = [];
  while (!existsSync(existingAncestor)) {
    const parent = dirname(existingAncestor);
    if (parent === existingAncestor) return resolve(path);
    missingSegments.unshift(basename(existingAncestor));
    existingAncestor = parent;
  }
  return join(
    normalizeExistingPathForGitComparison(existingAncestor),
    ...missingSegments,
  );
}

/**
 * FNXC:SkillReadBoundary 2026-07-21-12:00:
 * GitHub #2384 / FN-8466 requires the exact host-advertised additional skill
 * roots to drive both pi discovery and the worktree Read boundary. Resolve and
 * deduplicate once so the manifest cannot advertise a skill body the boundary
 * rejects through a divergent raw-path list.
 */
export function normalizeAdditionalSkillPaths(paths?: readonly string[]): string[] {
  const seen = new Set<string>();
  const normalizedPaths: string[] = [];

  for (const path of paths ?? []) {
    if (!path?.trim()) continue;
    const normalizedPath = normalizeExistingPathForGitComparison(resolve(path));
    if (!seen.has(normalizedPath)) {
      seen.add(normalizedPath);
      normalizedPaths.push(normalizedPath);
    }
  }

  return normalizedPaths;
}

function isSameOrInsidePath(parentPath: string, childPath: string): boolean {
  const rel = relative(parentPath, childPath);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

async function isCompleteGitWorktree(worktreePath: string): Promise<boolean> {
  try {
    const { stdout } = await execAsync("git rev-parse --show-toplevel", {
      cwd: worktreePath,
      encoding: "utf-8",
    });
    return normalizeExistingPathForGitComparison(stdout.trim()) === normalizeExistingPathForGitComparison(worktreePath);
  } catch {
    return false;
  }
}

async function assertValidWorktreeSession(cwd: string, projectRoot: string): Promise<void> {
  if (!existsSync(cwd)) {
    throw new Error(`Refusing to start coding agent in missing worktree: ${cwd}`);
  }
  if (!existsSync(join(cwd, ".git")) || !await isCompleteGitWorktree(cwd)) {
    throw new Error(`Refusing to start coding agent in incomplete worktree: ${cwd}`);
  }
  if (!await isRegisteredGitWorktree(projectRoot, cwd)) {
    throw new Error(`Refusing to start coding agent in unregistered git worktree: ${cwd}`);
  }
}

/**
 * Check if a path is allowed to be accessed from a worktree session.
 * Rules:
 * - Paths inside the worktree are always allowed
 * - Project root .fusion/memory/ files are allowed (for durable project learnings)
 * - Task attachments under .fusion/tasks/N/attachments/ are allowed (for reading context files)
 * - Sibling task specs (.fusion/tasks/N/PROMPT.md and task.json) are allowed for
 *   read-only tools (read/glob/grep) so agents can consult dependency specs.
 * - Host-advertised additional skill roots are allowed for read-only tools only.
 * - All other paths outside the worktree are rejected
 *
 * @param worktreePath - Absolute path to the worktree directory
 * @param projectRoot - Absolute path to the project root (derived from worktree)
 * @param requestedPath - The path being accessed
 * @param toolName - Tool making the request (controls read-only exceptions)
 * @param readOnlyExtraRoots - Host-advertised roots readable by read-only tools
 * @returns true if allowed, false if rejected
 */
function isWorktreeAllowedPath(
  worktreePath: string,
  projectRoot: string,
  requestedPath: string,
  toolName?: string,
  readOnlyExtraRoots: readonly string[] = [],
): boolean {
  // Normalize paths
  const worktreeResolved = resolve(worktreePath);
  const projectRootResolved = resolve(projectRoot);
  const requestedResolved = isAbsolute(requestedPath) ? resolve(requestedPath) : resolve(worktreeResolved, requestedPath);
  const worktreeCanonical = normalizeExistingPathForGitComparison(worktreeResolved);
  const projectRootCanonical = normalizeExistingPathForGitComparison(projectRootResolved);
  const requestedCanonical = normalizeExistingPathForGitComparison(requestedResolved);

  // Check if path is inside the worktree
  if (
    isSameOrInsidePath(worktreeResolved, requestedResolved) ||
    isSameOrInsidePath(worktreeCanonical, requestedCanonical)
  ) {
    return true; // Path is inside the worktree
  }

  // Exception: project root `.fusion/memory/` files for durable project learnings
  const relToProjectRoot = relative(projectRootResolved, requestedResolved).replace(/\\/g, "/");
  const relToCanonicalProjectRoot = relative(projectRootCanonical, requestedCanonical).replace(/\\/g, "/");
  const projectRelativePaths = [relToProjectRoot, relToCanonicalProjectRoot];
  if (
    projectRelativePaths.some((relPath) =>
      relPath === ".fusion/memory" ||
      relPath === ".fusion/memory/" ||
      relPath.startsWith(".fusion/memory/")
    )
  ) {
    return true;
  }

  // Exception: task attachments under `.fusion/tasks/*/attachments/*`
  if (projectRelativePaths.some((relPath) => relPath.match(/^\.fusion\/tasks\/[^/]+\/attachments\//))) {
    return true;
  }

  // Exception (read-only): sibling task specs so the agent can consult the
  // PROMPT.md / task.json of dependency tasks without needing them copied
  // into the worktree. `glob`/`grep` are narrow enough to allow as well so
  // the agent can discover them; writes and bash remain restricted.
  const readOnlyTools = new Set(["read", "glob", "grep"]);
  if (toolName && readOnlyTools.has(toolName)) {
    if (projectRelativePaths.some((relPath) => /^\.fusion\/tasks\/[^/]+\/(PROMPT\.md|task\.json)$/.test(relPath))) {
      return true;
    }

    /*
    FNXC:SkillReadBoundary 2026-07-21-12:00:
    GitHub #2384 / FN-8466 lets agents Read only the specific additional skill
    roots advertised by this session. Do not extend this exception to write,
    edit, or bash: plugin skill bodies remain host-owned read-only context.
    */
    if (readOnlyExtraRoots.some((root) => {
      const rootResolved = resolve(root);
      const rootCanonical = normalizeExistingPathForGitComparison(rootResolved);
      return isSameOrInsidePath(rootResolved, requestedResolved)
        || isSameOrInsidePath(rootCanonical, requestedCanonical);
    })) {
      return true;
    }
  }

  // All other paths outside the worktree are rejected
  return false;
}

/**
 * Wrap tools with worktree boundary validation.
 * When cwd is a worktree path, file operations are validated against worktree boundaries.
 *
 * @param tools - Array of tool definitions to wrap
 * @param worktreePath - Absolute path to the worktree directory (if applicable)
 * @param projectRoot - Absolute path to the project root (if applicable)
 * @param readOnlyExtraRoots - Host-advertised roots readable by read/glob/grep only
 * @returns Wrapped tools with boundary validation
 */
/**
 * Build a tool result payload in the shape pi-coding-agent / pi-ai expect
 * (content as an array of typed blocks, isError=true) rather than a bare
 * `{ok:false,error}` object. Returning the bare object leaves the toolResult
 * message with `content: undefined`, which pi's downstream handling later
 * crashes on with "Cannot read properties of undefined (reading 'filter')".
 */
function boundaryRejection(message: string, details?: Record<string, unknown>) {
  return {
    content: [{ type: "text", text: message }],
    isError: true,
    ok: false,
    error: message,
    ...(details ? { details } : {}),
  };
}

function normalizeApprovalRequestCategory(
  category: PermanentAgentActionCategory,
): AgentPermissionPolicyActionCategory {
  if (category === "none") {
    return "command_execution";
  }
  return category;
}

function buildPermanentAgentApprovalDedupeKey(input: {
  requesterActorId?: string;
  taskId?: string;
  toolName: string;
  category: PermanentAgentActionCategory;
}): string {
  return [
    input.requesterActorId ?? "",
    input.taskId ?? "",
    input.toolName,
    input.category,
  ].join("|");
}

const GATE_BYPASS_TOOL_NAMES = new Set([
  "fn_heartbeat_done",
  "fn_send_message",
  "fn_post_room_message",
]);

export function wrapToolsWithBoundary(
  tools: ToolDefinition[],
  worktreePath: string | null,
  projectRoot: string | null,
  readOnlyExtraRoots: readonly string[] = [],
): ToolDefinition[] {
  if (!worktreePath || !projectRoot) {
    return tools; // Not a worktree session, no wrapping needed
  }

  const normalizedReadOnlyExtraRoots = normalizeAdditionalSkillPaths(readOnlyExtraRoots);

  return tools.map((tool) => {
    // Only wrap tools that access the filesystem
    const fileToolNames = new Set(["read", "write", "edit", "glob", "grep", "bash"]);
    if (!fileToolNames.has(tool.name)) {
      return tool;
    }

    // Store the original execute function
    const originalExecute = tool.execute as any;

     
    return {
      ...tool,
       
      execute: async (...args: any[]) => {
        const _toolCallId = args[0] as string;
        const params = args[1] as Record<string, unknown>;
        const _signal = args[2] as AbortSignal | undefined;

        // Check path argument for file operations
        const pathArg = params.path as string | undefined;
        if (pathArg && !isWorktreeAllowedPath(worktreePath, projectRoot, pathArg, tool.name, normalizedReadOnlyExtraRoots)) {
          const relToProject = relative(projectRoot, pathArg);
          return boundaryRejection(
            `Path "${relToProject}" is outside the worktree boundary. ` +
              `Coding agents can only modify files inside the current worktree. ` +
              `Existing exceptions include .fusion/memory/ and task attachments; ` +
              `read-only tools may also access sibling task specs and host-advertised skill roots.`,
          );
        }

        // For bash, also check the working directory if specified
        const cwdArg = params.cwd as string | undefined;
        if (tool.name === "bash" && cwdArg && !isWorktreeAllowedPath(worktreePath, projectRoot, cwdArg, tool.name)) {
          return boundaryRejection(
            `Working directory is outside the worktree boundary. ` +
              `Commands must run inside the worktree.`,
          );
        }

        // Call the original tool implementation with all arguments passed through
        return originalExecute(...args);
      },
    };
  });
}

export function wrapToolsWithCccCampaignPhaseToolPolicy(
  tools: ToolDefinition[],
  policy: AgentOptions["cccCampaignPhaseToolPolicy"] | undefined,
  approvedMcpDiscoveryToolNames: readonly string[] = [],
): ToolDefinition[] {
  if (!policy) return tools;
  const readOnlyToolNames = new Set(
    policy.readOnlyToolNames.map((name) => name.trim().toLowerCase()).filter(Boolean),
  );
  if (readOnlyToolNames.size === 0) return tools;
  const exemptToolNames = new Set(
    (policy.exemptToolNames ?? []).map((name) => name.trim().toLowerCase()).filter(Boolean),
  );
  const approvedMcpDiscoveryNames = new Set(
    approvedMcpDiscoveryToolNames.map((name) => name.trim().toLowerCase()).filter(Boolean),
  );
  const guidanceLimit = Number.isSafeInteger(policy.maxReadOnlyToolCallsBeforeGuidance)
    ? Math.max(1, policy.maxReadOnlyToolCallsBeforeGuidance)
    : 1;
  const refusalLimit = Math.max(
    guidanceLimit + 1,
    Number.isSafeInteger(policy.maxReadOnlyToolCallsBeforeRefusal)
      ? policy.maxReadOnlyToolCallsBeforeRefusal
      : 1,
  );
  let readOnlyToolCalls = 0;
  let postRefusalMutationAttempted = false;
  const pathWithinAdmittedRoots = (path: string): boolean => {
    if (!policy.worktreePath || !policy.allowedWriteRoots?.length) return true;
    const worktree = resolve(policy.worktreePath);
    const target = isAbsolute(path) ? resolve(path) : resolve(worktree, path);
    if (!isSameOrInsidePath(worktree, target)) return false;
    return policy.allowedWriteRoots.some((root) => {
      const admitted = resolve(worktree, root);
      return isSameOrInsidePath(admitted, target);
    });
  };
  const pathInsideCandidateWorktree = (path: string): boolean => {
    if (!policy.worktreePath) return false;
    const worktree = normalizePathWithExistingAncestorForComparison(policy.worktreePath);
    const target = normalizePathWithExistingAncestorForComparison(
      isAbsolute(path) ? path : resolve(policy.worktreePath, path),
    );
    return isSameOrInsidePath(worktree, target);
  };
  const visibleBashTargetWithinAdmittedRoots = (path: string): boolean => {
    if (!policy.worktreePath || !policy.allowedWriteRoots?.length) return true;
    const worktree = normalizePathWithExistingAncestorForComparison(policy.worktreePath);
    const target = normalizePathWithExistingAncestorForComparison(
      isAbsolute(path) ? path : resolve(policy.worktreePath, path),
    );
    return policy.allowedWriteRoots.some((root) => {
      const admitted = normalizePathWithExistingAncestorForComparison(resolve(worktree, root));
      return isSameOrInsidePath(admitted, target);
    });
  };
  const isCandidateMutationAttempt = (
    toolName: string,
    params: Record<string, unknown> | undefined,
  ): boolean => {
    if (!isCccCampaignExplicitMutationToolCall(toolName, params)) return false;
    const normalized = toolName.trim().toLowerCase();
    if (normalized === "write" || normalized === "edit") {
      return typeof params?.path === "string" && pathWithinAdmittedRoots(params.path);
    }
    if (normalized !== "bash" || typeof params?.command !== "string") return true;
    const visibleTargets = cccCampaignVisibleBashWriteTargets(params.command);
    if (!policy.worktreePath || !policy.allowedWriteRoots?.length) return true;
    if (visibleTargets.length === 0) return false;
    return visibleTargets.some((path) =>
      pathInsideCandidateWorktree(path) && visibleBashTargetWithinAdmittedRoots(path));
  };
  const appendGuidance = (
    result: unknown,
    message: string,
    details: Record<string, unknown>,
  ): unknown => {
    if (!result || typeof result !== "object" || Array.isArray(result)) return result;
    const value = result as Record<string, unknown>;
    if (!Array.isArray(value.content)) return result;
    return {
      ...value,
      content: [...value.content, { type: "text", text: message }],
      isError: value.isError === true,
      details: {
        ...(typeof value.details === "object" && value.details ? value.details : {}),
        ...details,
      },
    };
  };
  const refuseIfExhausted = (toolName: string) => readOnlyToolCalls > refusalLimit
    ? boundaryRejection(policy.refusalMessage, {
        phase: "DISCOVER",
        toolName,
        readOnlyToolCalls,
        maxReadOnlyToolCallsBeforeRefusal: refusalLimit,
      })
    : undefined;
  const custodyViolationResult = (
    result: unknown,
    message: string,
    details: Record<string, unknown> = {},
  ) => {
    const original = result && typeof result === "object" && !Array.isArray(result)
      ? result as Record<string, unknown>
      : {};
    const originalContent = Array.isArray(original.content) ? original.content : [];
    return {
      ...original,
      content: [...originalContent, { type: "text", text: message }],
      details: {
        ...details,
        originalToolResult: result,
      },
      isError: true,
      terminate: true,
      ok: false,
      error: message,
    };
  };
  return tools.map((tool) => {
    const normalizedToolName = tool.name.trim().toLowerCase();
    const exempt = exemptToolNames.has(normalizedToolName);
    const originalExecute = tool.execute as any;
    return {
      ...tool,
      // pi-agent-core executes tool batches in parallel by default. Campaign
      // counters and candidate fingerprints are custody state, so every tool
      // in this policy must participate in one deterministic sequence.
      executionMode: "sequential" as const,
      execute: async (...args: any[]) => {
        const params = args[1] as Record<string, unknown> | undefined;
        if (policy.completionSignalOnly?.() && !exempt) {
          policy.onSignalOnlyViolation?.(tool.name);
          return {
            ...boundaryRejection(
              policy.signalOnlyRefusalMessage
                ?? "CCC_CAMPAIGN_PHASE_SIGNAL_ONLY_REFUSED: fn_complete_phase is the only allowed tool in this handshake.",
              { phase: "AWAIT_PHASE_SIGNAL", toolName: tool.name },
            ),
            terminate: true,
          };
        }
        if (exempt) return originalExecute(...args);
        if (
          (normalizedToolName === "write" || normalizedToolName === "edit")
          && typeof params?.path === "string"
          && !pathWithinAdmittedRoots(params.path)
        ) {
          return boundaryRejection(
            `CCC_CAMPAIGN_WRITE_ENVELOPE_REFUSED: ${tool.name} target ${params.path} is outside the admitted write roots.`,
            {
              phase: policy.currentPhase?.(),
              toolName: tool.name,
              path: params.path,
              allowedWriteRoots: policy.allowedWriteRoots,
            },
          );
        }
        if (normalizedToolName === "bash" && typeof params?.command === "string") {
          const unsafeProcessReason = cccCampaignUnsafeBashProcessReason(params.command);
          if (unsafeProcessReason) {
            return boundaryRejection(
              "CCC_CAMPAIGN_PROCESS_CONTROL_REFUSED: campaign Bash must stay foreground-only and cannot kill host processes.",
              {
                phase: policy.currentPhase?.(),
                toolName: tool.name,
                reason: unsafeProcessReason,
              },
            );
          }
          const visibleTraversalRoot = cccCampaignVisibleBashTraversalRoots(params.command)
            .find((path) => !pathInsideCandidateWorktree(path));
          if (visibleTraversalRoot) {
            return boundaryRejection(
              `CCC_CAMPAIGN_BASH_SCOPE_REFUSED: ${tool.name} traversal root ${visibleTraversalRoot} is outside the assigned campaign worktree.`,
              {
                phase: policy.currentPhase?.(),
                toolName: tool.name,
                path: visibleTraversalRoot,
                worktreePath: policy.worktreePath,
              },
            );
          }
          const visibleForeignTarget = cccCampaignVisibleBashWriteTargets(params.command)
            .find((path) => pathInsideCandidateWorktree(path) && !visibleBashTargetWithinAdmittedRoots(path));
          if (visibleForeignTarget) {
            return boundaryRejection(
              `CCC_CAMPAIGN_WRITE_ENVELOPE_REFUSED: ${tool.name} target ${visibleForeignTarget} is outside the admitted write roots.`,
              {
                phase: policy.currentPhase?.(),
                toolName: tool.name,
                path: visibleForeignTarget,
                allowedWriteRoots: policy.allowedWriteRoots,
              },
            );
          }
        }
        const potentialMutation = isCccCampaignPotentialMutationToolCall(tool.name, params);
        const executeWithCustody = async () => {
          const baseline = potentialMutation
            ? await policy.capturePotentialMutationBaseline?.()
            : undefined;
          const result = await originalExecute(...args);
          if (potentialMutation && policy.onPotentialMutationSettled) {
            const settlement = await policy.onPotentialMutationSettled(
              tool.name,
              params,
              baseline,
              result,
            );
            if (settlement.violation) {
              return {
                result: custodyViolationResult(
                  result,
                  settlement.violation.message,
                  settlement.violation.details,
                ),
                custodyViolation: true,
                confirmedMutation: false,
              };
            }
          }
          const confirmedMutation = potentialMutation
            ? await policy.onPotentialMutationCompleted?.(tool.name, params) ?? false
            : false;
          return { result, custodyViolation: false, confirmedMutation };
        };
        if ((policy.currentPhase?.() ?? "DISCOVER") !== "DISCOVER") {
          return (await executeWithCustody()).result;
        }
        const nativeDiscovery = (
          readOnlyToolNames.has(normalizedToolName)
          && isCccCampaignDiscoveryToolCall(tool.name, params)
        );
        const approvedMcpDiscovery = approvedMcpDiscoveryNames.has(normalizedToolName);
        if (normalizedToolName.startsWith("mcp__") && !approvedMcpDiscovery) {
          return boundaryRejection(
            "CCC_CAMPAIGN_UNAPPROVED_MCP_TOOL_REFUSED: this MCP tool is not in the exact admitted discovery catalog.",
            {
              phase: "DISCOVER",
              toolName: tool.name,
            },
          );
        }
        const discovery = nativeDiscovery || approvedMcpDiscovery;
        if (discovery) {
          if (approvedMcpDiscovery) {
            policy.onApprovedMcpDiscoveryToolCall?.(tool.name, params);
          }
          readOnlyToolCalls += 1;
          const refusal = refuseIfExhausted(tool.name);
          if (refusal) return refusal;
          const execution = await executeWithCustody();
          const { result } = execution;
          if (execution.custodyViolation) return result;
          if (readOnlyToolCalls > guidanceLimit) {
            return appendGuidance(result, policy.guidanceMessage, {
              phase: "DISCOVER",
              toolName: tool.name,
              readOnlyToolCalls,
              maxReadOnlyToolCallsBeforeGuidance: guidanceLimit,
            });
          }
          return result;
        }

        const candidateMutationAttempt = isCandidateMutationAttempt(tool.name, params);
        if (
          readOnlyToolCalls >= refusalLimit
          && (!candidateMutationAttempt || postRefusalMutationAttempted)
        ) {
          return boundaryRejection(policy.refusalMessage, {
            phase: "DISCOVER",
            toolName: tool.name,
            readOnlyToolCalls,
            maxReadOnlyToolCallsBeforeRefusal: refusalLimit,
          });
        }
        if (readOnlyToolCalls >= refusalLimit && candidateMutationAttempt) {
          postRefusalMutationAttempted = true;
        }

        const execution = await executeWithCustody();
        const { result, confirmedMutation } = execution;
        if (execution.custodyViolation || !potentialMutation) return result;
        if (confirmedMutation || (policy.currentPhase?.() ?? "DISCOVER") !== "DISCOVER") {
          return result;
        }

        // Unknown Bash syntax is allowed to run once so real mutations are not
        // blocked. If the controller fingerprint stays unchanged, count it as
        // discovery after execution so wrappers cannot create an unbounded bypass.
        readOnlyToolCalls += 1;
        const refusal = refuseIfExhausted(tool.name);
        if (refusal) return refusal;
        if (readOnlyToolCalls > guidanceLimit) {
          return appendGuidance(result, policy.guidanceMessage, {
            phase: "DISCOVER",
            toolName: tool.name,
            readOnlyToolCalls,
            maxReadOnlyToolCallsBeforeGuidance: guidanceLimit,
          });
        }
        return result;
      },
    };
  });
}

function resolveApprovedMcpDiscoveryToolNames(
  policy: AgentOptions["cccCampaignPhaseToolPolicy"] | undefined,
  toolset: McpSessionToolset | undefined,
): string[] {
  if (!policy?.approvedMcpDiscoveryTools?.length || !toolset?.toolSources.length) return [];
  const approvedSources = new Set(
    policy.approvedMcpDiscoveryTools.map(({ serverName, toolName }) => `${serverName}\0${toolName}`),
  );
  return toolset.toolSources
    .filter(({ serverName, sourceToolName }) => approvedSources.has(`${serverName}\0${sourceToolName}`))
    .map(({ exposedToolName }) => exposedToolName);
}

function appendResourceLoaderSystemPrompt(
  resourceLoader: ResourceLoader,
  prompt: string | undefined,
): ResourceLoader {
  const extra = prompt?.trim();
  if (!extra) return resourceLoader;
  return {
    getExtensions: () => resourceLoader.getExtensions(),
    getSkills: () => resourceLoader.getSkills(),
    getPrompts: () => resourceLoader.getPrompts(),
    getThemes: () => resourceLoader.getThemes(),
    getAgentsFiles: () => resourceLoader.getAgentsFiles(),
    getSystemPrompt: () => resourceLoader.getSystemPrompt(),
    getAppendSystemPrompt: () => [...resourceLoader.getAppendSystemPrompt(), extra],
    extendResources: (paths) => resourceLoader.extendResources(paths),
    reload: (options) => resourceLoader.reload(options),
  };
}

/*
FNXC:CCCEffectReceipts 2026-07-23-20:38:
This is the committed effect boundary: the ToolDefinition execute closure passed
to createAgentSession. Fusion owns the logical envelope; provider call IDs are
only fencing evidence. The database state reaches dispatched_unknown before the
handler and committed before its result returns upstream.
*/
export function wrapCccToolsWithDurableEffectReceipts(
  tools: ToolDefinition[],
  store: CccEffectReceiptStore,
  sessionId: string,
  turnContext: { controllerToken: string; current: () => { turnKey: string; nextSlot: number } },
): ToolDefinition[] {
  /*
  FNXC:CCCEffectReceiptSingleFlight 2026-07-23-20:06:
  A durable receipt is visible only after its flush, so concurrent controllers
  can both observe an absent receipt. Scope a transient claim to the durable
  store (not an individual wrapper/controller), keyed by the canonical receipt
  identity. The leader's committed result is shared with followers; a failure
  clears only the local claim while the durable unknown receipt remains a
  replay barrier until reconciliation.
  */
  const turnTails = new Map<string, Promise<void>>();
  return tools.map((tool) => {
    const originalExecute = tool.execute as (...args: any[]) => Promise<any>;
    return {
      ...tool,
      execute: async (...args: any[]) => {
        const turn = turnContext.current();
        const slotOrdinal = turn.nextSlot++;
        const input = {
          sessionId,
          toolCallId: String(args[0] ?? ""),
          toolName: tool.name,
          arguments: args[1] ?? {},
          controllerToken: turnContext.controllerToken,
          turnKey: turn.turnKey,
          slotOrdinal,
        };
        const storeScope = store as object;
        let claims = cccEffectReceiptInFlightClaims.get(storeScope);
        if (!claims) {
          claims = new Map<string, Promise<any>>();
          cccEffectReceiptInFlightClaims.set(storeScope, claims);
        }
        const prepared = prepareCccEffectReceipt(input);
        const identity = `${prepared.effectScopeId}\0${prepared.turnKey}\0${prepared.slotOrdinal}`;
        const existing = claims.get(identity);
        if (existing) return existing;

        const prior = turnTails.get(turn.turnKey) ?? Promise.resolve();
        const claimed = prior.then(async () => {
          const reservation = await reserveCccEffectReceipt(store, input);
          if (reservation.state === "committed") {
            if (reservation.result === undefined) {
              throw new Error("CCC committed effect replay lacks a durable structured result");
            }
            return reservation.result;
          }
          await store.markCccEffectReceiptDispatched(reservation);
          // Do not clear a dispatched_unknown receipt when the handler throws:
          // the downstream effect may have occurred and replay must reconcile.
          /*
           * The durable row stores only the argument digest, not the raw
           * payload, so a freshly reserved record legitimately rehydrates
           * `forwardedArguments` as undefined. Forward the validated in-memory
           * prepared payload to the handler; use the reservation only for
           * durable state and committed-result replay.
           */
          const result = await originalExecute(args[0], prepared.forwardedArguments, ...args.slice(2));
          await store.commitCccEffectReceipt(reservation, result);
          return result;
        });
        turnTails.set(turn.turnKey, claimed.then(() => undefined, () => undefined));
        claims.set(identity, claimed);
        void claimed.then(
          () => {
            if (claims!.get(identity) === claimed) claims!.delete(identity);
          },
          () => {
            if (claims!.get(identity) === claimed) claims!.delete(identity);
          },
        );
        return claimed;
      },
    };
  });
}

export function wrapToolsWithRtkRewrite(
  tools: ToolDefinition[],
  options: RtkRewriteOptions = resolveRtkRewriteOptions(),
): ToolDefinition[] {
  const resolvedOptions = normalizeRtkRewriteOptions(options);

  if (resolvedOptions.mode !== "rewrite") {
    return tools;
  }

  return tools.map((tool) => {
    if (tool.name !== "bash") {
      return tool;
    }

    const originalExecute = tool.execute as any;
    return {
      ...tool,
      execute: async (...args: any[]) => {
        const params = args[1] as Record<string, unknown> | undefined;
        const command = params?.command;
        if (typeof command !== "string" || !command.trim()) {
          return originalExecute(...args);
        }

        const signal = args[2] as AbortSignal | undefined;
        const rewrittenCommand = await rewriteCommandWithRtk(command, resolvedOptions, signal);
        if (!rewrittenCommand) {
          return originalExecute(...args);
        }

        const rewrittenArgs = [...args];
        rewrittenArgs[1] = { ...(params ?? {}), command: rewrittenCommand };
        return originalExecute(...rewrittenArgs);
      },
    };
  });
}

export function wrapToolsWithPermanentAgentGating(
  tools: ToolDefinition[],
  gating: PermanentAgentGatingContext | undefined,
): ToolDefinition[] {
  if (!gating) {
    return tools;
  }

  return tools.map((tool) => {
    // FN-3852/FN-3855: terminal completion and send-message coordination
    // primitives must never be approval-gated, or open sessions can deadlock.
    if (GATE_BYPASS_TOOL_NAMES.has(tool.name)) {
      return tool;
    }

    const originalExecute = tool.execute as any;
    return {
      ...tool,
      execute: async (...args: any[]) => {
        const params = (args[1] ?? {}) as Record<string, unknown>;
        const decision = resolvePermanentAgentToolDecision({
          toolName: tool.name,
          args: params,
          gating,
        });

        if (decision.disposition === "allow") {
          return originalExecute(...args);
        }

        const details: Record<string, unknown> = {
          disposition: decision.disposition,
          category: decision.category,
          toolName: decision.toolName,
          ...(decision.disposition === "require-approval" ? { requiresApproval: true } : {}),
        };

        if (decision.disposition === "require-approval") {
          const dedupeKey = buildPermanentAgentApprovalDedupeKey({
            requesterActorId: gating.requester?.actorId,
            taskId: gating.taskId,
            toolName: decision.toolName,
            category: decision.category,
          });
          details.approvalDedupeKey = dedupeKey;

          let approvalRequest = await gating.findPendingApprovalRequest?.(dedupeKey);
          if (!approvalRequest && gating.createApprovalRequest) {
            // FNXC:AgentGating 2026-07-05-00:00:
            // FN-7609: pass the dedupe key through so the gating closure can persist
            // it into targetAction.context.approvalDedupeKey — without this, the
            // findPendingApprovalRequest lookup above can never match and every
            // retrying heartbeat tick mints a fresh duplicate approval request.
            approvalRequest = await gating.createApprovalRequest({
              category: normalizeApprovalRequestCategory(decision.category),
              toolName: decision.toolName,
              args: params,
              approvalDedupeKey: dedupeKey,
            });
          }

          if (approvalRequest?.id) {
            details.approvalRequestId = approvalRequest.id;
          }
        }

        const reason = decision.disposition === "block"
          ? `Action blocked by permanent-agent policy (${decision.category}) for tool ${decision.toolName}`
          : `Action requires approval (${decision.category}) before tool ${decision.toolName} can run`;

        return boundaryRejection(reason, details);
      },
    };
  });
}

export function wrapToolsWithActionGate(
  tools: ToolDefinition[],
  gateContext: AgentActionGateContext | undefined,
): ToolDefinition[] {
  if (!gateContext) {
    return tools;
  }

  return tools.map((tool) => {
    // FN-3852/FN-3855: terminal completion and send-message coordination
    // primitives must never be approval-gated, or open sessions can deadlock.
    if (GATE_BYPASS_TOOL_NAMES.has(tool.name)) {
      return tool;
    }

    const originalExecute = tool.execute as any;
    return {
      ...tool,
      execute: async (...args: any[]) => {
        const params = (args[1] ?? {}) as Record<string, unknown>;
        const decision = evaluateAgentActionGate({
          agentId: gateContext.agentId,
          taskId: gateContext.taskId,
          toolName: tool.name,
          args: params,
          permissionPolicy: gateContext.permissionPolicy,
        });

        const latestApproval = gateContext.findApprovalByDedupeKey
          ? await gateContext.findApprovalByDedupeKey(decision.approvalDedupeKey)
          : await gateContext.findPendingApprovalByDedupeKey?.(decision.approvalDedupeKey).then((request) =>
            request ? { id: request.id, status: "pending" as const } : null
          );

        const gateOutcome = resolveGateOutcome(decision, latestApproval ?? null);

        if (gateOutcome.outcome === "allow") {
          return originalExecute(...args);
        }

        if (gateOutcome.outcome === "execute-once-then-complete") {
          const result = await originalExecute(...args);
          if (gateOutcome.approvalRequestId) {
            await gateContext.markApprovalCompleted?.(gateOutcome.approvalRequestId);
          }
          return result;
        }

        if (gateOutcome.outcome === "block") {
          if (latestApproval?.status === "denied") {
            return buildGateRejection(
              {
                ...decision,
                metadata: {
                  ...decision.metadata,
                  approvalRequestId: latestApproval.id,
                  dedupeKey: decision.approvalDedupeKey,
                },
              },
              "Action was denied by approver. The agent must not retry this action.",
            );
          }

          return buildGateRejection(
            decision,
            `Action blocked by permission policy (${decision.category}) for ${gateContext.agentName}`,
          );
        }

        /*
        FNXC:AgentGating 2026-07-05-00:00:
        FN-7608: pauseForApproval (which pauses the task AND suspends the
        in-flight session — see executor.ts buildActionGateContext) must run
        for BOTH the newly-created-request sub-case and the reused-pending
        sub-case. Previously it only ran when a fresh approval request was
        minted, so a second identical gated call that resolved to an already-
        pending request (dedupe working as designed) never paused/suspended
        the session — the agent's turn kept going and it hunted for ungated
        workarounds instead of stopping. resolveGateOutcome() already
        guarantees no duplicate request is created on the reused-pending path
        (gateOutcome.approvalRequestId is set from the existing pending row),
        so this only ever pauses once per distinct approval request.
        */
        let approvalRequestId = gateOutcome.approvalRequestId;
        if (!approvalRequestId) {
          const created = await gateContext.createApprovalRequest(decision, params) as { id?: string } | null;
          approvalRequestId = created?.id;
        }
        if (approvalRequestId) {
          await gateContext.pauseForApproval?.({ approvalRequestId, decision });
        }

        return buildGateRejection(
          {
            ...decision,
            metadata: {
              ...decision.metadata,
              ...(approvalRequestId ? { approvalRequestId } : {}),
              dedupeKey: decision.approvalDedupeKey,
            },
          },
          `Action requires approval (request ${approvalRequestId ?? "pending"}). Task paused and session suspended awaiting decision; do not attempt alternatives.`,
        );
      },
    };
  });
}

/**
 * FNXC:SessionRouting 2026-06-23-16:40:
 * Outbound LLM chat completion requests must carry `X-Session-Id` and
 * `X-Session-Affinity` headers (GitHub issue #1675). These are widely
 * understood by LLM gateways, proxies, and observability tooling:
 *  - Gateways/routers use them for sticky routing, keeping consecutive requests
 *    from one conversation on the same backend or cache instance.
 *  - Observability tools (e.g. Langfuse, Arize) use them to group individually
 *    stateless API calls into a single cohesive multi-turn chat trace.
 *  - Memory/proxy middleware uses them to fetch and append conversation history.
 *
 * Both headers carry the same stable identifier so sticky-routing affinity and
 * trace grouping refer to the same session. Builds the header pair for a given
 * session id.
 */
export function buildSessionRoutingHeaders(sessionId: string): Record<string, string> {
  return {
    "X-Session-Id": sessionId,
    "X-Session-Affinity": sessionId,
  };
}

/**
 * FNXC:SessionRouting 2026-06-23-16:40:
 * Merge the session-routing headers into every header set the model registry
 * resolves for outbound LLM requests (#1675). `getApiKeyAndHeaders` is the
 * single point pi-coding-agent uses to resolve per-request auth and headers
 * (for the main stream and compaction alike), so wrapping it applies the
 * headers to every HTTP-based provider path (built-in, custom, and
 * HTTP-streaming extension providers). Subprocess-based providers that make
 * their own outbound HTTP calls inside a child process (e.g. CLI bridges) are
 * outside this seam and do not inherit the headers.
 * Operating on the resolved output (rather than re-registering providers)
 * preserves provider-specific headers and never disturbs API-key resolution.
 */
export function attachSessionRoutingHeaders(modelRuntime: ModelRuntime, sessionId: string): void {
  /*
  FNXC:ModelCatalog 2026-07-16-17:45:
  pi 0.80.8 routes session request auth through ModelRuntime.getAuth rather than
  ModelRegistry.getApiKeyAndHeaders. Decorate the runtime seam so routing headers
  still reach every SDK-dispatched request before createAgentSession receives it.

  FNXC:SessionRouting 2026-07-16-19:05:
  The FN-8142 migration to ModelRuntime.getAuth dropped the pre-migration defensive
  invariant that a missing resolution method must NOT break session creation. Restore it:
  no-op (warn) instead of throwing on `getAuth.bind` when the runtime lacks getAuth, so a
  future pi rename removing the method degrades to un-tagged requests rather than a hard fail.
  */
  const runtimeWithAuth = modelRuntime as unknown as { getAuth?: ModelRuntime["getAuth"] };
  if (typeof runtimeWithAuth.getAuth !== "function") {
    piLog.warn("attachSessionRoutingHeaders: modelRuntime.getAuth missing; skipping session-routing header wiring");
    return;
  }
  const routingHeaders = buildSessionRoutingHeaders(sessionId);
  const resolveAuth = modelRuntime.getAuth.bind(modelRuntime) as ModelRuntime["getAuth"];
  (modelRuntime as unknown as { getAuth: ModelRuntime["getAuth"] }).getAuth = (async (providerOrModel: Parameters<ModelRuntime["getAuth"]>[0], overrides?: Parameters<ModelRuntime["getAuth"]>[1]) => {
    const result = await resolveAuth(providerOrModel as never, overrides);
    return result ? {
      ...result,
      auth: { ...result.auth, headers: { ...result.auth.headers, ...routingHeaders } },
    } : undefined;
  }) as ModelRuntime["getAuth"];
}

/**
 * Create a pi agent session configured for fn.
 * Reuses the user's existing pi auth and model configuration.
 *
 * Returned sessions are wrapped so `session.dispose()` emits pi's
 * `session_shutdown` extension event before teardown.
 */
function withMcpPromptOptions(promptOptions: unknown, mcpServers: ResolvedMcpServerDefinition[] | undefined): unknown {
  if (!mcpServers || mcpServers.length === 0) return promptOptions;
  if (promptOptions && typeof promptOptions === "object" && !Array.isArray(promptOptions)) {
    return { ...(promptOptions as Record<string, unknown>), mcpServers };
  }
  return { mcpServers };
}

export async function createFnAgent(options: AgentOptions): Promise<AgentResult> {
  /*
   * FNXC:CCCSubscriptionPolicy 2026-07-23-14:19:
   * createFnAgent is the public engine entrypoint before either pi provider
   * dispatch or stdio MCP connection. Fail closed here for ccc-fusion unless
   * the caller supplies subscriptionReady === true; this structural check
   * neither probes auth nor reads credentials.
   */
  assertCccFusionSubscriptionReady(options);
  const cccProviderAttemptBinding = validateCccProviderAttemptBinding(options.cccProviderAttemptBinding);
  const cccToolPolicy = cccProviderAttemptBinding?.toolPolicy;
  if (cccProviderAttemptBinding && options.profile !== CCC_FUSION_PROFILE) {
    throw new Error("cccProviderAttemptBinding is only allowed for the ccc-fusion profile");
  }
  const customProviders = readCustomProviders();
  assertCccCustomProviderEgress(options, customProviders);
  assertCccPlanningSessionBinding(options, cccProviderAttemptBinding, customProviders);
  piLog.log(`createFnAgent called (tools=${options.tools}, provider=${options.defaultProvider}, model=${options.defaultModelId})`);
  // FNXC:McpConfig 2026-06-25-22:02:
  // The pi session is the final shared forwarding seam for direct createFnAgent lanes. Forward the resolved MCP set only to MCP-capable provider/runtime combinations and keep unsupported lanes content-free by logging just provider/runtime/count metadata.
  const requestedMcpServers = options.mcpServers ?? [];
  const forwardedMcpServers = runtimeSupportsMcp("pi", options.defaultProvider) ? requestedMcpServers : [];
  if (requestedMcpServers.length > 0 && forwardedMcpServers.length === 0) {
    logMcpForwardingSkipped({ runtimeId: "pi", provider: options.defaultProvider, skippedCount: requestedMcpServers.length, lane: "createFnAgent" });
  }
  // FNXC:CccSealedBootstrap 2026-10-16-10:50: Policy sessions never bootstrap host auth or model catalogs.
  const sealedProvider = cccToolPolicy === undefined ? undefined : customProviders.find(
    (provider) => customProviderRegistryKey(provider, customProviders) === options.defaultProvider,
  );
  if (cccToolPolicy !== undefined && !sealedProvider) throw new Error("CCC_SEALED_MODEL_RUNTIME_ROUTE_REFUSED");
  const modelRegistry = sealedProvider
    ? createCccSealedModelRegistry(sealedProvider, options.defaultProvider!, options.defaultModelId!)
    : await createFusionModelRegistry(createFusionAuthStorage());
  const modelRuntime = modelRegistry.modelRuntime;
  const cccTransportClosures = new Set<Promise<void>>();

  if (options.profile === CCC_FUSION_PROFILE) {
    const cccProviderAttemptState = createCccProviderAttemptSessionState();
    /*
     * FNXC:CCCSubscriptionPolicy 2026-07-23-14:38:
     * createAgentSession dispatches provider traffic through this per-session
     * ModelRuntime rather than an engine-level provider option. Carry only the
     * explicit ccc-fusion marker and positive structural readiness result to
     * direct stream seams; ModelRuntime completion methods delegate through
     * those streams. The provider then fails closed before its child spawn
     * when the caller omits readiness. This never reads auth state or forwards
     * credentials.
     */
    const dispatchCccFusionStream = (
      dispatch: (...args: any[]) => any,
      model: any,
      context: any,
      requestOptions: any,
    ) => {
      // FNXC:CccSealedBootstrap 2026-10-16-10:50: Pi appends cwd to custom prompts; the recorded sealed prompt owns the actual request bytes.
      const sealedContext = cccToolPolicy === undefined ? context : {
        ...context,
        systemPrompt: options.systemPromptLayers
          ? [options.systemPromptLayers.stable, options.systemPromptLayers.dynamic].filter(Boolean).join("\n\n")
          : options.systemPrompt,
      };
      const expectedModelId = model.id as string;
      const omniRouteRequested = requireCccTerminalRouteRequestedIdentity(
        cccProviderAttemptBinding?.receiptAdapterId,
        expectedModelId,
        cccProviderAttemptBinding?.terminalRouteMembers,
      );
      const optionsWithBoundary = {
        ...(requestOptions ?? {}),
        profile: CCC_FUSION_PROFILE,
        subscriptionReady: true,
        maxRetries: 0,
      };
      const priorOnPayload = optionsWithBoundary.onPayload as
        | ((payload: unknown, model: unknown) => unknown | Promise<unknown>)
        | undefined;
      optionsWithBoundary.onPayload = async (payload: unknown) => {
        const prior = priorOnPayload ? await priorOnPayload(payload, model) : undefined;
        const resolved = prior === undefined ? payload : prior;
        if (!resolved || typeof resolved !== "object" || Array.isArray(resolved)) {
          throw new Error("ccc-fusion provider payload did not expose a structured model identity");
        }
        return {
          ...(resolved as Record<string, unknown>),
          model: expectedModelId,
        };
      };
      /*
       * pi-ai records responseModel only when the provider-reported model differs
       * from model.id. Use a private in-process probe id while forcing the exact
       * configured id onto the outbound payload, then restore the public request
       * model on every event/result. A missing provider model stays missing, an
       * alias stays visible, and an exact echo becomes independently observable.
       */
      const dispatchModel = omniRouteRequested
        ? model
        : { ...model, id: `__fusion_ccc_response_probe__${expectedModelId}` };
      const source = cccProviderAttemptBinding
        ? createCccProviderAttemptControlledStream({
          binding: cccProviderAttemptBinding,
          state: cccProviderAttemptState,
          omniRouteRequested,
          dispatch,
          model,
          dispatchModel,
          context: sealedContext,
          requestOptions: optionsWithBoundary,
        })
        : dispatch(dispatchModel, sealedContext, optionsWithBoundary);
      const closed = Promise.resolve(source.result())
        .catch(() => undefined)
        .then(() => awaitNodeTransportCloseCallbacks());
      cccTransportClosures.add(closed);
      void closed.then(() => cccTransportClosures.delete(closed));
      return restoreCccStreamRequestModel(source, expectedModelId);
    };
    const stream = modelRuntime.stream.bind(modelRuntime);
    modelRuntime.stream = ((model, context, streamOptions) =>
      dispatchCccFusionStream(stream, model, context, streamOptions)) as typeof modelRuntime.stream;
    const streamSimple = modelRuntime.streamSimple.bind(modelRuntime);
    modelRuntime.streamSimple = ((model, context, streamOptions) =>
      dispatchCccFusionStream(streamSimple, model, context, streamOptions)) as typeof modelRuntime.streamSimple;
  }

  // Resolve the project root early so extension providers, skill discovery,
  // and resource loading all use the correct root when cwd is a worktree,
  // subdirectory, or any path other than the project root itself.
  const resolvedProjectRoot = getProjectRootFromWorktree(options.cwd) ?? resolvePiExtensionProjectRoot(options.cwd);
  /*
  FNXC:CccSessionToolPolicy 2026-10-15-05:07:
  Policy-bound planning and linked writer sessions must not execute discovered project or user extension factories during provider bootstrap. The resource loader's noExtensions flag comes later; skip this discovery before it can execute, while keeping explicit custom-provider registration below.
  */
  if (cccToolPolicy === undefined) {
    await registerExtensionProviders(resolvedProjectRoot, modelRegistry);
  }

  for (const provider of cccToolPolicy === undefined ? customProviders : []) {
    try {
      const registryKey = customProviderRegistryKey(provider, customProviders);
      const api = resolveCustomProviderApiType(provider.apiType);
      const receiptAdapterSelected = cccProviderAttemptBinding?.receiptAdapterId
        === "terminal-route-sse-comments.v1"
        && registryKey === options.defaultProvider;
      const registeredApi = receiptAdapterSelected
        ? CCC_TERMINAL_ROUTE_RECEIPT_API
        : api;
      // FNXC:ProviderAuth 2026-07-08-00:00:
      // FN-7689: reuse the shared `buildCustomProviderModels` helper (custom-provider-registry.ts)
      // instead of building the model list inline here. This is registration path B (the
      // `createFnAgent` inline path); path A is `custom-provider-registry.ts`'s `toProviderConfig`.
      // Before this fix path B set no `compat` at all, so an opted-in provider's
      // `anthropicPromptCaching` flag only took effect via path A and silently dropped here —
      // exactly the drift risk called out for FN-7689. Sharing the builder makes that
      // impossible to reintroduce.
      modelRegistry.registerProvider(registryKey, {
        baseUrl: provider.baseUrl,
        api: registeredApi,
        apiKey: resolveCustomProviderApiKey(provider),
        models: buildCustomProviderModels(provider, api).map((candidate) => ({
          ...candidate,
          api: registeredApi,
        })),
        ...(receiptAdapterSelected
          ? { streamSimple: streamCccTerminalRouteReceipt }
          : {}),
      });
      piLog.log(`Registered custom provider "${provider.name}" (key=${registryKey}, id=${provider.id})`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const registryKey = customProviderRegistryKey(provider, customProviders);
      piLog.warn(`Failed to register custom provider "${provider.name}" (key=${registryKey}, id=${provider.id}, apiType=${provider.apiType}, baseUrl=${provider.baseUrl}): ${message}`);
    }
  }
  if (cccToolPolicy === undefined) {
    await refreshFusionModelRegistry(modelRegistry, {
      log: (message) => extensionsLog.warn(message),
    });
    mergeSupplementalAnthropicModels(modelRegistry, (message) => extensionsLog.warn(message));
    /*
     * FNXC:ModelCatalog 2026-07-09-00:00:
     * FN-7754 mirrors the dashboard register-model-routes.ts supplemental merge seam so the GPT-5.6 codenamed OpenAI-Codex models surface on the engine createFnAgent registry-seeding path, not just /api/models. FN-7745 only wired the dashboard surface; this merge is additive and dedupe-safe, so pinned catalog rows win and no duplicate ids are added.
     */
    mergeSupplementalOpenAiCodexModels(modelRegistry, (message) => extensionsLog.warn(message));
  }

  // Build the pi built-in tool set. We deliberately do NOT use the bundled
  // `createCodingTools` / `createReadOnlyTools` presets — they're missing
  // tools that pi-claude-cli's Claude→pi name mapping depends on (Glob→find,
  // Grep→grep). When a coding session ran via Claude CLI tried `Glob`, pi
  // returned "Tool find not found" and the agent looped. Compose explicitly
  // so every tool referenced by tool-mapping.ts is registered.
  const bashToolOptions = options.taskEnv
    ? {
        spawnHook: ({ command, cwd, env }: { command: string; cwd: string; env: NodeJS.ProcessEnv }) => ({
          command,
          cwd,
          env: {
            ...env,
            ...options.taskEnv,
          },
        }),
      }
    : undefined;

  const isReadonly = options.tools === "readonly";
  const normalizedToolsAllowlist = options.toolsAllowlist === undefined
    ? undefined
    : new Set(options.toolsAllowlist.map((name) => name.trim().toLowerCase()).filter(Boolean));
  const isAllowedByToolAllowlist = (toolName: string): boolean => normalizedToolsAllowlist === undefined || normalizedToolsAllowlist.has(toolName.trim().toLowerCase());
  /*
  FNXC:CccSessionToolPolicy 2026-10-14-21:20:
  Card C2 (D11, CONTRACT-v3 section 2.13). A binding with a tool policy closes the session tool set: options.tools and the allowlists stop selecting tools, Pi's built-ins are never created, and the session gets only the policy's tools, the confined ones built over cccConfinement (grep is Fusion's) and the rest from customTools. Any MCP server, and any builtin allowlist, tools allowlist or custom tool outside the policy, is refused here with CCC_SESSION_TOOL_POLICY_REFUSED, before an MCP connection or a session exists. Host extensions, skills and RTK are skipped below, and the final list is checked again after the wrapper chain.
  */
  const cccPolicyTools = cccToolPolicy
    ? resolveCccPolicySessionTools({
        policy: cccToolPolicy,
        confinement: options.cccConfinement!,
        cwd: options.cwd,
        customTools: options.customTools ?? [],
        mcpServerNames: requestedMcpServers.map((server) => server.name),
        builtinToolsAllowlist: options.builtinToolsAllowlist,
        toolsAllowlist: options.toolsAllowlist,
      })
    : undefined;
  const builtins = cccPolicyTools ? [] : [
    createReadTool(options.cwd),
    createBashTool(options.cwd, bashToolOptions),
    createEditTool(options.cwd),
    createWriteTool(options.cwd),
    createGrepTool(options.cwd),
    createFindTool(options.cwd),
    createLsTool(options.cwd),
  ] as ToolDefinition[];
  const modeFilteredTools = isReadonly
    ? builtins.filter((tool) => isReadonlyAllowed(tool.name))
    : builtins;
  const tools = cccPolicyTools ?? modeFilteredTools.filter((tool) => isAllowedByToolAllowlist(tool.name));
  // Suppress lint about unused presets — kept in scope for incremental migration.
  void createCodingTools;
  void createReadOnlyTools;

  // Detect if this is a worktree session and apply path boundaries
  const worktreePath = options.cwd;
  const worktreeProjectRoot = getProjectRootFromWorktree(worktreePath);
  if (worktreeProjectRoot) {
    await assertValidWorktreeSession(worktreePath, worktreeProjectRoot);
  }
  const boundaryContext = { worktreePath, worktreeProjectRoot };

  // resolvedProjectRoot was computed above (before registerExtensionProviders)
  // and is reused here for resource loader and skill discovery.

  // Compaction is explicitly enabled to prevent context-window overflow during
  // long-running agent conversations (triage, execution, review, merge).
  // When the context fills up, pi auto-compacts the conversation history to
  // keep the session alive without manual intervention. This must remain enabled
  // as a reliability safeguard — disabling it would cause overflow failures.
  const settingsManager = SettingsManager.inMemory({
    compaction: { enabled: true },
    retry: options.profile === CCC_FUSION_PROFILE
      ? { enabled: false, maxRetries: 0 }
      : { enabled: true, maxRetries: 3 },
  });

  // Resolve explicit model selection if provider and model ID are specified.
  // If the primary configured model cannot be resolved but a fallback model is
  // configured, prefer the fallback as the initial model selection.
  let selectedModel;
  let fallbackModel;
  try {
    selectedModel = resolveConfiguredModel(
      modelRegistry,
      "primary",
      options.defaultProvider,
      options.defaultModelId,
      options.profile,
    );
  } catch (primaryResolutionError) {
    if (options.profile === CCC_FUSION_PROFILE) {
      throw primaryResolutionError;
    }
    if (!options.fallbackProvider || !options.fallbackModelId) {
      throw primaryResolutionError;
    }
    fallbackModel = resolveConfiguredModel(
      modelRegistry,
      "fallback",
      options.fallbackProvider,
      options.fallbackModelId,
      options.profile,
    );
    selectedModel = fallbackModel;
  }

  if (!fallbackModel) {
    fallbackModel = resolveConfiguredModel(
      modelRegistry,
      "fallback",
      options.fallbackProvider,
      options.fallbackModelId,
      options.profile,
    );
  }

  // Resolve skill selection: explicit skillSelection wins over convenience `skills`
  let effectiveSkillSelection: SkillSelectionContext | undefined = options.skillSelection;
  if (!effectiveSkillSelection && options.skills && options.skills.length > 0) {
    piLog.log(`Using skills from convenience parameter: [${options.skills.join(", ")}]`);
    effectiveSkillSelection = {
      projectRootDir: resolvedProjectRoot,
      requestedSkillNames: options.skills,
      sessionPurpose: "executor",
    };
  }

  // Resolve skill selection if provided
  let skillsOverrideFn: ReturnType<typeof createSkillsOverrideFromSelection> | undefined;
  if (effectiveSkillSelection && cccToolPolicy === undefined) {
    const selectionResult = resolveSessionSkills(effectiveSkillSelection);
    if (selectionResult.diagnostics.length > 0) {
      const purpose = effectiveSkillSelection.sessionPurpose ?? "skills";
      for (const diag of selectionResult.diagnostics) {
        if (diag.type === "info" && diag.message.startsWith("Configured skill pattern:")) continue;
        const msg = `[skills] [${purpose}] ${diag.type}: ${diag.message}`;
        if (diag.type === "error") piLog.error(msg);
        else if (diag.type === "warning") piLog.warn(msg);
        else piLog.log(msg);
      }
    }
    skillsOverrideFn = createSkillsOverrideFromSelection(selectionResult, {
      requestedSkillNames: effectiveSkillSelection.requestedSkillNames,
      sessionPurpose: effectiveSkillSelection.sessionPurpose,
    });
  }

  /*
  FNXC:SkillReadBoundary 2026-07-21-12:00:
  GitHub #2384 / FN-8466 requires one canonical additional-skill list for both
  DefaultResourceLoader's manifest and the worktree boundary. A skill location
  the loader advertises must be readable, while the boundary grants it only to
  read/glob/grep rather than write/edit/bash.
  */
  const normalizedAdditionalSkillPaths = cccToolPolicy === undefined
    ? normalizeAdditionalSkillPaths(options.additionalSkillPaths)
    : [];

  // `tools: "readonly"` MUST mean a hermetically sealed read-only session with
  // respect to host extension injection. Host extensions (`@runfusion/fusion`)
  // can register write tools like `fn_task_create`, so they are deliberately
  // EXCLUDED in readonly mode. Caller-supplied `customTools` are preserved,
  // since heartbeat/reviewer flows explicitly provide engine-owned tools.
  // This keeps summarizer/compaction sessions safe while retaining intended
  // delegation/memory tools for readonly engine sessions.
  /*
  FNXC:MergeQueue 2026-07-15-11:08:
  Also skip host extensions for sessionPurpose "merger". Merge agents only need coding builtins (git/bash); host fn_* tools open a second store and can wedge the merge on hung fn_task_show. Engine-owned customTools (if ever supplied) still pass through.
  */
  const skipHostExtensions = isReadonly || options.sessionPurpose === "merger" || cccToolPolicy !== undefined;
  const effectiveExtensionPaths = skipHostExtensions ? [] : hostExtensionPaths;
  if (skipHostExtensions && hostExtensionPaths.length > 0) {
    /*
    FNXC:MergeQueue 2026-07-15-11:20:
    Log the actual skip reason (readonly vs sessionPurpose) so future skip reasons do not mislabel as "merger".
    */
    const skipReason = cccToolPolicy !== undefined
      ? "tool-policy"
      : isReadonly
      ? "readonly"
      : `sessionPurpose=${options.sessionPurpose ?? "unknown"}`;
    piLog.log(`${skipReason} session — host extensions (${hostExtensionPaths.length}) skipped`);
  }

  const defaultResourceLoader = new DefaultResourceLoader({
    cwd: resolvedProjectRoot,
    agentDir: getFusionAgentDir(),
    settingsManager,
    systemPromptOverride: () => options.systemPromptLayers?.stable ?? options.systemPrompt,
    appendSystemPromptOverride: () =>
      options.systemPromptLayers?.dynamic
        ? [options.systemPromptLayers.dynamic]
        : [],
    ...(effectiveExtensionPaths.length > 0 ? { additionalExtensionPaths: [...effectiveExtensionPaths] } : {}),
    ...(normalizedAdditionalSkillPaths.length > 0 && cccToolPolicy === undefined
      ? { additionalSkillPaths: normalizedAdditionalSkillPaths }
      : {}),
    ...(skillsOverrideFn && cccToolPolicy === undefined ? { skillsOverride: skillsOverrideFn } : {}),
    // FNXC:CccSealedBootstrap 2026-10-16-10:50: Skip discovery itself, including SYSTEM/APPEND_SYSTEM reads before overrides.
    ...(cccToolPolicy !== undefined ? {
      noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true,
      systemPrompt: options.systemPromptLayers?.stable ?? options.systemPrompt,
      appendSystemPrompt: [],
      agentsFilesOverride: () => ({ agentsFiles: [] }),
    } : {}),
  });
  // FNXC:CccSealedBootstrap 2026-10-16-10:50: Default reload discovers package/skill paths before applying noSkills; sealed sessions never run it.
  const resourceLoader: ResourceLoader = cccToolPolicy === undefined ? defaultResourceLoader : {
    getExtensions: () => defaultResourceLoader.getExtensions(),
    getSkills: () => ({ skills: [], diagnostics: [] }),
    getPrompts: () => ({ prompts: [], diagnostics: [] }),
    getThemes: () => ({ themes: [], diagnostics: [] }),
    getAgentsFiles: () => ({ agentsFiles: [] }),
    getSystemPrompt: () => options.systemPromptLayers?.stable ?? options.systemPrompt,
    getAppendSystemPrompt: () => options.systemPromptLayers?.dynamic ? [options.systemPromptLayers.dynamic] : [],
    extendResources: () => { throw new Error("CCC_SEALED_SESSION_RESOURCES_REFUSED"); },
    reload: async () => undefined,
  };
  await resourceLoader.reload();

  const sessionManager = options.sessionManager ?? SessionManager.inMemory();
  normalizeSessionHistoryEntries(sessionManager as unknown as SessionManagerLike);

  // FNXC:SessionRouting 2026-06-23-16:40:
  // Tag every outbound LLM chat completion request with stable session-routing
  // headers (X-Session-Id / X-Session-Affinity) for gateway sticky routing and
  // observability trace grouping (#1675). Prefer the task id, which is stable
  // across pause/resume (each resume spins up a fresh SessionManager), and fall
  // back to the pi session id for non-task sessions (chat, summarizer, reviewer).
  const piSessionId = typeof sessionManager.getSessionId === "function"
    ? sessionManager.getSessionId()
    : undefined;
  const sessionRoutingId = options.taskId ?? piSessionId;
  if (sessionRoutingId) {
    attachSessionRoutingHeaders(modelRuntime, sessionRoutingId);
  }

  let cccReceiptBinding: CccEffectReceiptBinding | undefined;
  let cccReceiptBindingPromise: Promise<CccEffectReceiptBinding> | undefined;
  let cccControllerToken = options.cccEffectReceiptControllerToken ?? randomUUID();
  const resolveCccReceiptBinding = async (boundaryTools: readonly ToolDefinition[]): Promise<CccEffectReceiptBinding | undefined> => {
    if (options.profile !== CCC_FUSION_PROFILE) return undefined;
    if (!options.cccEffectReceiptBinder) {
      if (!options.cccEffectReceiptStore || !options.cccEffectReceiptSessionId) return undefined;
      return {
        store: options.cccEffectReceiptStore,
        sessionId: options.cccEffectReceiptSessionId,
        controllerToken: cccControllerToken,
        keepTurnOpen: options.cccEffectReceiptKeepTurnOpen === true,
      };
    }
    if (!cccReceiptBindingPromise) {
      const authorities: CccExecutionToolAuthority[] = boundaryTools
        .map((tool) => ({
          authority: tool.name,
          parametersSha256: createHash("sha256")
            .update(canonicalCccToolSchemaJson(tool.parameters))
            .digest("hex"),
        }))
        .sort((left, right) => left.authority.localeCompare(right.authority)
          || left.parametersSha256.localeCompare(right.parametersSha256));
      cccReceiptBindingPromise = options.cccEffectReceiptBinder(authorities).then((binding) => {
        cccReceiptBinding = binding;
        cccControllerToken = binding.controllerToken;
        return binding;
      });
    }
    return cccReceiptBindingPromise;
  };
  const cccReceiptStore = (): CccEffectReceiptStore | undefined => cccReceiptBinding?.store ?? options.cccEffectReceiptStore;
  const cccReceiptSessionId = (): string | undefined => cccReceiptBinding?.sessionId ?? options.cccEffectReceiptSessionId;
  const cccKeepTurnOpen = (): boolean => cccReceiptBinding?.keepTurnOpen ?? options.cccEffectReceiptKeepTurnOpen === true;
  let cccOpenTurn: { turnKey: string; nextSlot: number } | undefined;
  const openCccTurnForPrompt = async (): Promise<void> => {
    const store = cccReceiptStore();
    const sessionId = cccReceiptSessionId();
    if (options.profile !== CCC_FUSION_PROFILE || !store || !sessionId) return;
    const turn = await store.openCccEffectTurn(
      sessionId,
      cccControllerToken,
    );
    cccOpenTurn = { turnKey: turn.turnKey, nextSlot: 0 };
  };
  const closeCccTurnAfterPrompt = async (): Promise<void> => {
    const store = cccReceiptStore();
    const sessionId = cccReceiptSessionId();
    if (cccKeepTurnOpen()) return;
    if (!cccOpenTurn || !store || !sessionId) return;
    await store.closeCccEffectTurn(
      sessionId,
      cccOpenTurn.turnKey,
      cccControllerToken,
    );
    cccOpenTurn = undefined;
  };

  const createSessionWithModel = async (modelOverride?: typeof selectedModel) => {
    if (options.profile === CCC_FUSION_PROFILE && modelOverride) {
      requireCccTerminalRouteRequestedIdentity(
        cccProviderAttemptBinding?.receiptAdapterId,
        modelOverride.id,
        cccProviderAttemptBinding?.terminalRouteMembers,
      );
    }
    // pi-coding-agent 0.68+: `tools` is a string[] allowlist of tool names, not
    // Tool instances. We need boundary-wrapped versions of the built-ins, so we
    // suppress the defaults with `noTools: "builtin"` and register our wrapped
    // tools through `customTools` instead. The wrapped tools preserve the same
    // names (`read`, `bash`, ...) as the built-ins they replace.
    let mcpToolset: McpSessionToolset | undefined;
    const allowReadonlyMcpTools = options.allowMcpToolsInReadonly === true;
    if (forwardedMcpServers.length > 0 && (!isReadonly || allowReadonlyMcpTools)) {
      /*
       * FNXC:McpConfig 2026-06-27-14:06:
       * pi-coding-agent does not have a createAgentSession `mcpServers` option, so passing resolved servers is silently ignored. Connect MCP servers here and merge namespaced tools into the same customTools filtering/gating/boundary pipeline as engine tools before the session sees them.
       *
       * FNXC:McpConfig 2026-06-29-00:00:
       * Planning and mission interviews are read-only lanes that still need operator-configured documentation/context MCP tools. They must opt in explicitly; other read-only sessions continue to skip MCP connection so unknown external tools do not bypass the read-only allowlist by default.
       */
      mcpToolset = await connectMcpSessionTools(forwardedMcpServers, {
        cwd: options.cwd,
        clientFactory: options.mcpClientFactory,
        logger: piLog,
        retryDelayMs: options.mcpBootstrapRetryDelayMs,
        /*
         * FNXC:CCCSubscriptionPolicy 2026-07-23-13:58:
         * This is the real engine-to-stdio-MCP child seam. Forward only the
         * exact positive ccc-fusion profile and its structural readiness bit,
         * so absent or false readiness still reaches the fail-closed MCP guard
         * without exposing credentials, auth state, or other profile values.
         */
        ...(options.profile === CCC_FUSION_PROFILE
          ? {
              profile: CCC_FUSION_PROFILE,
              ...(options.subscriptionReady === true ? { subscriptionReady: true } : {}),
            }
          : {}),
      });
      /*
       * FNXC:McpConfig 2026-07-18-19:41:
       * MCP integrations are auxiliary capabilities. Exhausted bootstrap retries
       * remain observably different from a zero-server catalog, but must not
       * terminate the owning agent session or discard unrelated task work.
       */
      const bootstrapFailures = mcpToolset.skipped.filter(({ reason }) => reason !== "disabled");
      if (bootstrapFailures.length > 0) {
        piLog.warn(`MCP session continuing with unavailable servers: count=${bootstrapFailures.length}`);
      }
    } else if (forwardedMcpServers.length > 0 && isReadonly) {
      piLog.log(`readonly session — MCP servers (${forwardedMcpServers.length}) skipped`);
    }

    const approvedMcpDiscoveryToolNames = resolveApprovedMcpDiscoveryToolNames(
      options.cccCampaignPhaseToolPolicy,
      mcpToolset,
    );
    const sessionResourceLoader = appendResourceLoaderSystemPrompt(
      resourceLoader,
      mcpToolset ? buildMcpCapabilityPrompt(mcpToolset) : undefined,
    );

    const mcpReadonlyTools = new Set(mcpToolset?.tools ?? []);
    // FNXC:CccSessionToolPolicy 2026-10-14-21:20: card C2, a tool-policy session's custom tools are already in `tools` (D11).
    const candidateCustomTools = cccPolicyTools ? [] : [
      ...(options.customTools ?? []),
      ...(mcpToolset?.tools ?? []),
    ];
    const readonlyFilteredCustomTools = isReadonly
      ? filterCustomToolsForReadonly(
          candidateCustomTools,
          allowReadonlyMcpTools ? { allowTool: (tool) => mcpReadonlyTools.has(tool) } : {},
        )
      : { allowed: candidateCustomTools, denied: [] };
    const allowlistFilteredCustomTools = {
      ...readonlyFilteredCustomTools,
      allowed: readonlyFilteredCustomTools.allowed.filter((tool) => isAllowedByToolAllowlist(tool.name)),
    };
    if (isReadonly && readonlyFilteredCustomTools.denied.length > 0) {
      piLog.warn(
        `[pi] readonly mode: dropped ${readonlyFilteredCustomTools.denied.length} denied custom tool(s): ${readonlyFilteredCustomTools.denied.join(", ")}`,
      );
    }

    const toolChainStart: ToolDefinition[] = [
      ...(tools as ToolDefinition[]),
      ...allowlistFilteredCustomTools.allowed,
    ];
    const toolsWithRtkRewrite = cccToolPolicy ? toolChainStart : wrapToolsWithRtkRewrite(toolChainStart);
    /*
     * FNXC:AgentGating 2026-07-12-17:22:
     * MAIN-008 requires one approval authority per tool call. Executor sessions
     * provide the status-aware action gate for permanent, ephemeral, and
     * fallback task-worker identities; applying the legacy permanent gate
     * inside it would reject the call again after the outer gate consumed an
     * approved request. Standalone lanes without actionGateContext retain the
     * permanent gate unchanged.
     */
    const toolsWithPermanentGating = options.actionGateContext
      ? toolsWithRtkRewrite
      : wrapToolsWithPermanentAgentGating(toolsWithRtkRewrite, options.permanentAgentGating);
    const toolsWithActionGate = wrapToolsWithActionGate(
      toolsWithPermanentGating,
      options.actionGateContext,
    );
    const boundaryTools: ToolDefinition[] = wrapToolsWithBoundary(
      toolsWithActionGate,
      boundaryContext.worktreePath,
      boundaryContext.worktreeProjectRoot,
      normalizedAdditionalSkillPaths,
    );
    const phaseBoundedTools = wrapToolsWithCccCampaignPhaseToolPolicy(
      boundaryTools,
      options.cccCampaignPhaseToolPolicy,
      approvedMcpDiscoveryToolNames,
    );
    const cccBinding = await resolveCccReceiptBinding(phaseBoundedTools);
    const customToolList: ToolDefinition[] = options.profile === CCC_FUSION_PROFILE
      && cccBinding
      ? wrapCccToolsWithDurableEffectReceipts(
          phaseBoundedTools,
          cccBinding.store,
          cccBinding.sessionId,
          {
            controllerToken: cccControllerToken,
            current: () => {
              if (!cccOpenTurn) throw new Error("CCC effectful tool call occurred without an open Fusion turn");
              return cccOpenTurn;
            },
          },
        )
      : phaseBoundedTools;
    // Sort tools alphabetically by name for deterministic ordering.
    // Prompt caching requires the tool list to be byte-identical across
    // sessions — reordering breaks cache prefix matching.
    // Exception: fn_heartbeat_done must remain last (stable terminal signal
    // required by the heartbeat executor — see agent-heartbeat.ts).
    customToolList.sort((a, b) => a.name.localeCompare(b.name));
    const heartbeatDoneIdx = customToolList.findIndex((t) => t.name === "fn_heartbeat_done");
    if (heartbeatDoneIdx >= 0 && heartbeatDoneIdx < customToolList.length - 1) {
      const [doneTool] = customToolList.splice(heartbeatDoneIdx, 1);
      customToolList.push(doneTool);
    }
    /*
    FNXC:CccSessionToolPolicy 2026-10-14-21:20:
    Card C2 (D11). The tool-policy session's final list, after every wrapper, must still be exactly its policy: names, parameters (the toolset digest) and the confinement mark on every confined name, so a wrapper that dropped fn_complete_phase or swapped a tool refuses the session before it exists.
    */
    if (cccToolPolicy) assertCccPolicySessionFinalTools(cccToolPolicy, customToolList);
    // Last-chance abort hook. Fires *here* — after every awaited setup step
    // in createFnAgent (provider registration, worktree validation, resource
    // loader reload) and immediately before the actual LLM session spawn.
    // This is the latest synchronous decision point where the engine can
    // honor a pause that flipped during this function's setup window.
    if (options.beforeSpawnSession) {
      try {
        await options.beforeSpawnSession();
      } catch (error) {
        await mcpToolset?.dispose();
        throw error;
      }
    }
    /*
    FNXC:ModelCatalog 2026-07-16-18:00:
    createAgentSession accepts an optional options parameter; Fusion constructs and augments
    an options object before dispatch. Narrow away undefined so the ModelRuntime-capable SDK
    contract remains type-safe as tool allowlists are added.

    FNXC:ModelCatalog 2026-07-22-12:00:
    Bumped @earendil-works/pi-ai and pi-coding-agent from 0.80.10 to 0.81.1 (exact matched pin).
    0.81 adds full provider extensions, expanded usage accounting, Qwen Token Plan, llama.cpp
    router management, and resilient compaction retries; Fusion session creation stays on the
    ModelRuntime path already adopted in 0.80.8.
    */
    const createSessionOptions: NonNullable<Parameters<typeof createAgentSession>[0]> = {
      cwd: options.cwd,
      modelRuntime,
      resourceLoader: sessionResourceLoader,
      noTools: "builtin",
      customTools: customToolList,
      sessionManager,
      settingsManager,
      ...(modelOverride ? { model: modelOverride } : {}),
    };

    if (cccToolPolicy) {
      createSessionOptions.tools = customToolList.map((tool) => tool.name).sort();
    }
    if (!cccToolPolicy && options.builtinToolsAllowlist && options.builtinToolsAllowlist.length > 0) {
      const safeBuiltinAllowlist = (isReadonly
        ? options.builtinToolsAllowlist.filter((name) => READONLY_ALLOWLIST.includes(name as (typeof READONLY_ALLOWLIST)[number]))
        : options.builtinToolsAllowlist).filter(isAllowedByToolAllowlist);
      createSessionOptions.tools = [
        ...new Set([
          ...customToolList.map((tool) => tool.name),
          ...safeBuiltinAllowlist,
        ]),
      ].sort();
    }
    if (!cccToolPolicy && normalizedToolsAllowlist !== undefined) {
      createSessionOptions.tools = [
        ...new Set([
          ...customToolList.map((tool) => tool.name),
          ...options.toolsAllowlist!.map((name) => name.trim()).filter(Boolean),
        ]),
      ].sort();
    }

    try {
      const result = await createAgentSession(createSessionOptions);
      if (cccProviderAttemptBinding) {
        cccProviderAttemptSessions.add(result.session as unknown as object);
      }
      if (mcpToolset) {
        const sessionWithDispose = result.session as AgentSession & { dispose?: () => void | Promise<void> };
        const originalDispose = typeof sessionWithDispose.dispose === "function"
          ? sessionWithDispose.dispose.bind(sessionWithDispose)
          : () => undefined;
        let mcpDisposeStarted = false;
        sessionWithDispose.dispose = async () => {
          if (!mcpDisposeStarted) {
            mcpDisposeStarted = true;
            await mcpToolset.dispose();
          }
          await Promise.resolve(originalDispose());
        };
      }
      /*
       * FNXC:TokenAnalytics 2026-06-26-13:58:
       * Token analytics depends on every resolved lane model being visible on `session.model` after session creation. Some pi providers accept the explicit model override but do not mirror it back onto the session, so backfill the snapshot here before shared token accounting reads it.
       */
      if (modelOverride && !(result.session as AgentSession & { model?: unknown }).model) {
        (result.session as AgentSession & { model?: typeof modelOverride }).model = modelOverride;
      }
      /*
      FNXC:CCCTransport 2026-07-23-15:45:
      pi-ai records an OpenAI-compatible response model that differs from the
      request as `responseModel`. Pin the exact ccc provider/model identity on
      every primary, fallback, or recovery session so the shared prompt seam can
      refuse a provider-side alias before the turn is accepted.
      */
      if (options.profile === CCC_FUSION_PROFILE && modelOverride) {
        const terminalRouteReceiptSelected = cccProviderAttemptBinding?.receiptAdapterId
          === "terminal-route-sse-comments.v1";
        (result.session as CccResponseIdentitySession)[CCC_EXPECTED_RESPONSE_MODEL] = {
          provider: modelOverride.provider,
          modelId: modelOverride.id,
          ...(terminalRouteReceiptSelected ? { omniRoute: true } : {}),
          ...(cccProviderAttemptBinding?.terminalRouteMembers
            ? { terminalRouteMembers: cccProviderAttemptBinding.terminalRouteMembers }
            : {}),
        };
      }
      return result;
    } catch (error) {
      await mcpToolset?.dispose();
      throw error;
    }
  };

  const modelDescription = (model: typeof selectedModel): string => model ? `${model.provider}/${model.id}` : "unknown model";
  const configuredFallbackDiffers = Boolean(
    options.fallbackProvider
    && options.fallbackModelId
    && (options.fallbackProvider !== options.defaultProvider || options.fallbackModelId !== options.defaultModelId),
  );
  const hasDistinctFallback = Boolean(
    selectedModel
    && fallbackModel
    && (configuredFallbackDiffers || selectedModel.provider !== fallbackModel.provider || selectedModel.id !== fallbackModel.id),
  );
  const makeFallbackExhaustedError = (
    triggerPoint: "session-creation" | "prompt-time",
    attempts: number,
    underlying: unknown,
  ): ModelFallbackExhaustedError => {
    const underlyingReason = underlying instanceof Error ? underlying.message : String(underlying);
    return new ModelFallbackExhaustedError({
      primaryModel: modelDescription(selectedModel),
      fallbackModel: hasDistinctFallback ? modelDescription(fallbackModel) : undefined,
      triggerPoint,
      attempts,
      underlyingReason,
    });
  };

  const cccFallbackRefused = options.profile === CCC_FUSION_PROFILE;
  const makeCccFallbackRefusedError = (
    triggerPoint: "session-creation" | "prompt-time",
    underlying: unknown,
  ): CccFallbackRefusedError => new CccFallbackRefusedError(
    triggerPoint,
    modelDescription(selectedModel),
    modelDescription(fallbackModel),
    cccProviderAttemptBinding?.turnKey,
    underlying,
  );

  const emitFallbackUsed = async (
    triggerPoint: "session-creation" | "prompt-time",
    primaryFailure: unknown,
  ): Promise<void> => {
    if (!options.onFallbackModelUsed || !selectedModel || !fallbackModel || !hasDistinctFallback) {
      return;
    }
    const failureMessage = primaryFailure instanceof Error ? primaryFailure.message : String(primaryFailure);
    const normalizedFailure = failureMessage.toLowerCase();
    const failureCategory: FallbackModelUsedPayload["failureCategory"] =
      normalizedFailure.includes("auth")
      || normalizedFailure.includes("api key")
      || normalizedFailure.includes("credential")
      || normalizedFailure.includes("oauth")
      || normalizedFailure.includes("401")
      || normalizedFailure.includes("403")
        ? "authentication"
        : normalizedFailure.includes("rate limit") || normalizedFailure.includes("429") || normalizedFailure.includes("quota")
          ? "rate-limit"
          : isRetryableModelSelectionError(failureMessage)
            ? "model-selection"
            : "provider-error";
    await options.onFallbackModelUsed({
      primaryModel: `${selectedModel.provider}/${selectedModel.id}`,
      fallbackModel: `${fallbackModel.provider}/${fallbackModel.id}`,
      triggerPoint,
      taskId: options.taskId,
      taskTitle: options.taskTitle,
      timestamp: new Date().toISOString(),
      failureCategory,
    });
  };

  /*
   * FNXC:ModelFallback 2026-07-16-00:00:
   * FN-8098 requires a distinct fallback failure to get one final primary retry before
   * blocking. This bounded primary → fallback → primary sequence prevents fallback loops
   * while still surfacing an operator-actionable ModelFallbackExhaustedError after three attempts.
   */
  let sessionResult;
  let usingFallback = false;
  try {
    sessionResult = await createSessionWithModel(selectedModel);
    piLog.log(`Session created successfully (model=${selectedModel ? `${selectedModel.provider}/${selectedModel.id}` : "default"})`);
  } catch (err: any) {
    const wouldSwapToFallback = Boolean(
      fallbackModel && selectedModel && hasDistinctFallback && isRetryableModelSelectionError(err?.message || ""),
    );
    if (!wouldSwapToFallback) {
      piLog.error(`Session creation failed: ${err.message}`);
      throw err;
    }
    if (cccFallbackRefused) {
      piLog.error(`Session creation failed: ${err.message}`);
      throw makeCccFallbackRefusedError("session-creation", err);
    }
    piLog.warn(`Primary model failed (${err.message}), trying fallback`);
    usingFallback = true;
    try {
      sessionResult = await createSessionWithModel(fallbackModel);
    } catch (_fallbackErr: unknown) {
      // The final retry is intentionally primary and terminal even when fallback failed non-retryably.
      usingFallback = false;
      try {
        sessionResult = await createSessionWithModel(selectedModel);
      } catch (primaryRetryErr: unknown) {
        throw makeFallbackExhaustedError("session-creation", 3, primaryRetryErr);
      }
    }
    await emitFallbackUsed("session-creation", err);
    piLog.log("Fallback session created successfully");
  }

  let activeSession = sessionResult.session;
  wrapSessionDisposeWithShutdown(activeSession);
  installToolResultContentGuard(activeSession as AgentToolHookSession);
  installMessageContentGuard(activeSession as AgentToolHookSession, sessionManager as unknown as SessionManagerLike);
  (activeSession as any).__fusionMemoryAppendAvailable = options.customTools?.some((tool) => tool.name === FN_MEMORY_APPEND_TOOL_NAME) === true;
  const promptableSession = activeSession as PromptableSession;

  if (options.profile === CCC_FUSION_PROFILE) {
    (promptableSession as CccTransportClosureSession)[CCC_AWAIT_OWNED_TRANSPORT_CLOSURE] = async () => {
      await Promise.all([...cccTransportClosures]);
    };
  }

  let thinkingCompatibilityDisabled = false;
  const applyThinkingLevelIfSupported = (targetSession: AgentSession, sourceModel: string): void => {
    /*
     * FNXC:Settings-ThinkingLevel 2026-07-10-00:00:
     * Fallback-swap sessions apply the fallback model's configured thinking level, or transparently keep the lane/default level when no fallback-specific value exists. The compatibility-disable guard remains shared so thinking/reasoning conflicts disable explicit thinking for both primary and fallback paths.
     */
    const effectiveThinkingLevel = usingFallback
      ? options.fallbackThinkingLevel ?? options.defaultThinkingLevel
      : options.defaultThinkingLevel;
    if (!effectiveThinkingLevel || thinkingCompatibilityDisabled) {
      return;
    }
    try {
      (targetSession as PromptableSession).setThinkingLevel(effectiveThinkingLevel as any);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      if (!isThinkingReasoningConflictError(message)) {
        throw err;
      }
      thinkingCompatibilityDisabled = true;
      piLog.warn(`Disabling explicit thinking level for model ${sourceModel}: ${message}`);
    }
  };

  const wireFallbackHooks = (targetSession: PromptableSession): void => {
    installToolResultContentGuard(targetSession as unknown as AgentToolHookSession);
    installMessageContentGuard(
      targetSession as unknown as AgentToolHookSession,
      sessionManager as unknown as SessionManagerLike,
    );
    (targetSession as any).__fusionMemoryAppendAvailable = options.customTools?.some((tool) => tool.name === FN_MEMORY_APPEND_TOOL_NAME) === true;
    const deltaNormalizer = createStreamingDeltaNormalizer();
    targetSession.subscribe((event) => {
      if (event.type === "message_update") {
        const msgEvent = event.assistantMessageEvent;
        if (msgEvent.type === "text_delta") {
          // Repair dropped sentence-boundary spaces at the shared engine delta chokepoint,
          // including tool-call cross-message boundaries (see streaming-delta.ts).
          options.onText?.(deltaNormalizer.normalize(msgEvent.partial, msgEvent.contentIndex, msgEvent.delta, "text"));
        } else if (msgEvent.type === "thinking_delta") {
          // Repair dropped sentence-boundary spaces at the shared engine delta chokepoint,
          // including tool-call cross-message boundaries (see streaming-delta.ts).
          options.onThinking?.(deltaNormalizer.normalize(msgEvent.partial, msgEvent.contentIndex, msgEvent.delta, "thinking"));
        }
      }
      if (event.type === "tool_execution_start") {
        options.onToolStart?.(event.toolName, event.args as Record<string, unknown> | undefined);
      }
      if (event.type === "tool_execution_end") {
        options.onToolEnd?.(event.toolName, event.isError, event.result);
      }
    });
  };

  const swapPromptSession = async (modelToUse: typeof selectedModel): Promise<PromptableSession> => {
    if (!modelToUse) {
      throw new Error("Cannot swap session without a resolved model");
    }
    wrapSessionDisposeWithShutdown(activeSession);
    try {
      await Promise.resolve(activeSession.dispose());
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      piLog.warn(`Failed to dispose session during swap: ${msg}`);
    }
    const next = (await createSessionWithModel(modelToUse)).session as PromptableSession;
    wireFallbackHooks(next);
    wrapSessionDisposeWithShutdown(next);
    applyThinkingLevelIfSupported(next, `${modelToUse.provider}/${modelToUse.id}`);
    Object.setPrototypeOf(promptableSession, Object.getPrototypeOf(next));
    Object.assign(promptableSession, next);
    promptableSession.promptWithFallback = next.promptWithFallback ?? promptableSession.promptWithFallback;
    activeSession = next;
    return next;
  };

  promptableSession.promptWithFallback = async (prompt: string, promptOptions?: unknown) => {
    const effectivePromptOptions = withMcpPromptOptions(promptOptions, forwardedMcpServers);
    await openCccTurnForPrompt();
    try {
      await promptSessionAndCheck(activeSession, prompt, effectivePromptOptions);
      await closeCccTurnAfterPrompt();
      return;
    } catch (err: any) {
      const errorMessage = err?.message || "";
      if (isContextLimitError(errorMessage)) {
        // Context limit error — attempt auto-compaction and retry once
        const promptMemoryRetry = await retryWithCompactedPromptMemory(activeSession, prompt, effectivePromptOptions);
        if (promptMemoryRetry.recovered) {
          await closeCccTurnAfterPrompt();
          return;
        }
        if (promptMemoryRetry.error) {
          const retryMessage = promptMemoryRetry.error instanceof Error ? promptMemoryRetry.error.message : String(promptMemoryRetry.error);
          if (!isContextLimitError(retryMessage)) {
            throw promptMemoryRetry.error;
          }
        }

        const promptSectionRetry = await retryWithCompactedPromptSections(activeSession, prompt, effectivePromptOptions);
        if (promptSectionRetry.recovered) {
          await closeCccTurnAfterPrompt();
          return;
        }
        if (promptSectionRetry.error) {
          const retryMessage = promptSectionRetry.error instanceof Error ? promptSectionRetry.error.message : String(promptSectionRetry.error);
          if (!isContextLimitError(retryMessage)) {
            throw promptSectionRetry.error;
          }
        }

        piLog.warn("promptWithFallback: context limit error — attempting auto-compaction");
        await flushMemoryBeforeSessionCompaction(activeSession);
        const compactResult = await compactSessionContext(activeSession);
        if (compactResult) {
          piLog.log(`promptWithFallback: compaction succeeded (${compactResult.tokensBefore} tokens) — retrying prompt`);
          try {
            await promptSessionAndCheck(activeSession, prompt, effectivePromptOptions);
            await closeCccTurnAfterPrompt();
            return;
          } catch (retryErr: any) {
            const retryErrorMessage = retryErr?.message || "";
            piLog.error(`promptWithFallback: retry after auto-compaction failed: ${retryErrorMessage}`);
            // Throw original error to preserve original context
            throw err;
          }
        } else {
          piLog.error("promptWithFallback: compaction unavailable — propagating original error");
          throw err;
        }
      }

      if (!usingFallback && options.defaultThinkingLevel && !thinkingCompatibilityDisabled && isThinkingReasoningConflictError(errorMessage)) {
        thinkingCompatibilityDisabled = true;
        piLog.warn(`Prompt failed with thinking/reasoning conflict; retrying without explicit thinking level: ${errorMessage}`);
        const recoveredSession = await swapPromptSession(selectedModel);
        await promptSessionAndCheck(recoveredSession, prompt, effectivePromptOptions);
        await closeCccTurnAfterPrompt();
        return;
      }

      if (!fallbackModel || usingFallback || !isRetryableModelSelectionError(errorMessage)) {
        throw err;
      }
      if (!hasDistinctFallback) {
        throw makeFallbackExhaustedError("prompt-time", 1, err);
      }
      if (cccFallbackRefused) {
        throw makeCccFallbackRefusedError("prompt-time", err);
      }

      usingFallback = true;
      const fallbackSession = await swapPromptSession(fallbackModel);
      await emitFallbackUsed("prompt-time", err);

      // Retry with fallback model, also with auto-compaction support
      try {
        await promptSessionAndCheck(fallbackSession, prompt, effectivePromptOptions);
        await closeCccTurnAfterPrompt();
        return;
      } catch (_fallbackErr: unknown) {
        /*
         * FNXC:ModelFallback 2026-07-16-00:00:
         * Once a distinct fallback has failed, retry the primary exactly once regardless
         * of whether the fallback error is retryable or a context/compaction failure.
         * Resetting `usingFallback` ensures the final primary receives primary thinking.
         */
        usingFallback = false;
        try {
          const primaryRetrySession = await swapPromptSession(selectedModel);
          await promptSessionAndCheck(primaryRetrySession, prompt, effectivePromptOptions);
          await closeCccTurnAfterPrompt();
          return;
        } catch (primaryRetryErr: unknown) {
          throw makeFallbackExhaustedError("prompt-time", 3, primaryRetryErr);
        }
      }
    }
  };

  // Apply thinking level if specified (with compatibility fallback).
  applyThinkingLevelIfSupported(
    promptableSession,
    selectedModel ? `${selectedModel.provider}/${selectedModel.id}` : describeModel(promptableSession),
  );

  // Wire up event listeners
  const deltaNormalizer = createStreamingDeltaNormalizer();
  promptableSession.subscribe((event) => {
    if (event.type === "message_update") {
      const msgEvent = event.assistantMessageEvent;
      if (msgEvent.type === "text_delta") {
        // Repair dropped sentence-boundary spaces at the shared engine delta chokepoint,
        // including tool-call cross-message boundaries (see streaming-delta.ts).
        options.onText?.(deltaNormalizer.normalize(msgEvent.partial, msgEvent.contentIndex, msgEvent.delta, "text"));
      } else if (msgEvent.type === "thinking_delta") {
        // Repair dropped sentence-boundary spaces at the shared engine delta chokepoint,
        // including tool-call cross-message boundaries (see streaming-delta.ts).
        options.onThinking?.(deltaNormalizer.normalize(msgEvent.partial, msgEvent.contentIndex, msgEvent.delta, "thinking"));
      }
    }
    if (event.type === "tool_execution_start") {
      options.onToolStart?.(event.toolName, event.args as Record<string, unknown> | undefined);
    }
    if (event.type === "tool_execution_end") {
      options.onToolEnd?.(event.toolName, event.isError, event.result);
    }
  });

  return { session: promptableSession, sessionFile: promptableSession.sessionFile };
}
