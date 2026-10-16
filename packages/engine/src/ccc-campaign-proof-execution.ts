import { execFile as execFileCallback } from "node:child_process";
import { createHash } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { access, chmod, lstat, mkdtemp, realpath, readdir, rm, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, posix, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  CCC_PRD_VERIFIER_NODE_LOOPBACK_V1_SCHEMA_VERSION,
  CCC_PRD_PROOF_TERMINAL_ENVELOPE_V2_SCHEMA_VERSION,
  CCC_CAMPAIGN_PROOF_DEADLINE_EXPIRED_CODE,
  CccCampaignProofAttemptLimitError,
  beginCccCampaignProofAttemptDispatch,
  canonicalCccPrdJson,
  computeCccPrdProofDefinitionSha256,
  computeCccPrdProofV2AdmissionDigests,
  wellKnownGitBinaryPaths,
  reserveCccCampaignProofAttempt,
  settleCccCampaignProofAttempt,
  type AsyncDataLayer,
  type CccCampaignProofEvidenceV2,
  type CccCampaignProofExecutionRefusalCode,
  type CccCampaignProofTerminalEnvelopeV2,
  type CccCampaignTaskContext,
  type CccPrdProofPhase,
  type CccPrdProofV2,
  type TaskDetail,
  type TaskStore,
} from "@fusion/core";
import {
  admitAndMaterializeCccSemanticProof,
  boundedUtf8Excerpt,
  verifyCccSemanticProofToolchainBeforeSpawn,
  type CccSemanticProofMaterialization,
  type CccSemanticProofMaterializationInput,
} from "./ccc-campaign-proof-materialization.js";
import {
  acquireCccSemanticProofLoopbackPort,
  assertCccSemanticProofSandboxReady,
  inspectCccSemanticProofSandboxReadiness,
  isCccSemanticProofSandboxReady,
  runCccSemanticProofSandboxedProcess,
  type CccSemanticProofSandboxPolicyInput,
  type CccSemanticProofSandboxedProcessResult,
  type CccSemanticProofSandboxReadiness,
  type RunCccSemanticProofSandboxedProcessInput,
} from "./ccc-campaign-proof-sandbox.js";
import { AgentSemaphore, PRIORITY_EXECUTE } from "./concurrency.js";
import { resolveCccCampaignExpectedStartCommit } from "./ccc-campaign-required-commit.js";
import { PermanentError } from "./engine-errors.js";
import {
  MAX_TIMEOUT_SEC,
  inspectVerifierConfinementReadiness,
  isVerifierConfinementReady,
  runVerificationCommand,
  type RunVerificationOptions,
  type VerifierConfinementReadiness,
  type VerificationResult,
} from "./run-verification-tool.js";
import type {
  WorkflowNodeExecutionContext,
  WorkflowNodeHandler,
  WorkflowNodeResult,
} from "./workflow-graph-executor.js";

const execFile = promisify(execFileCallback);
const GIT_OBJECT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u;
const MAX_GIT_OUTPUT_BYTES = 8 * 1024 * 1024;
const GIT_TIMEOUT_MS = 10_000;
const MAX_SEMANTIC_PROOF_OUTPUT_BYTES = 128 * 1024;
const PROOF_OUTPUT_TAIL_CHARS = 8_000;
function proofRequiresNodeLoopback(proof: CccPrdProofV2): boolean {
  return proof.verifierProfile?.schema
    === CCC_PRD_VERIFIER_NODE_LOOPBACK_V1_SCHEMA_VERSION;
}

type ProofAttemptSnapshot = Readonly<{
  attemptKey: string;
  controllerToken: string;
  state: "reserved" | "dispatched_unknown" | "committed" | "proved_failed";
}>;

type ProofAttemptDispatchDecision =
  | Readonly<{ kind: "dispatch-permit"; attempt: ProofAttemptSnapshot }>
  | Readonly<{ kind: "dispatched-unknown" | "terminal"; attempt: ProofAttemptSnapshot }>;

export type CccCampaignProofAttemptApi = Readonly<{
  reserve(input: {
    layer: AsyncDataLayer;
    rootDir: string;
    taskId: string;
    proofId: string;
    scope?: "task" | "campaign";
    sourceCommit: string;
    sourceTree: string;
    workItemFence: {
      workItemId: string;
      runId: string;
      attempt: number;
    };
  }): Promise<ProofAttemptSnapshot>;
  begin(input: {
    layer: AsyncDataLayer;
    attemptKey: string;
    controllerToken: string;
  }): Promise<ProofAttemptDispatchDecision>;
  settle(input: {
    layer: AsyncDataLayer;
    attemptKey: string;
    controllerToken: string;
    result: {
      success: boolean;
      exitCode: number | null;
      durationMs: number;
      stdout: string;
      stderr: string;
      timedOut: boolean;
      killed: boolean;
      warnings: string[];
      changedPathsSha256?: string;
      negativeControlLabel?: string;
    };
  }): Promise<ProofAttemptSnapshot>;
}>;

export type CccCampaignSemanticProofAttemptApi = Readonly<{
  reserve(input: {
    layer: AsyncDataLayer;
    rootDir: string;
    taskId: string;
    proofId: string;
    attemptContractVersion: "v2";
    phase: CccPrdProofPhase;
    sourceCommit: string;
    sourceTree: string;
    workItemFence: {
      workItemId: string;
      runId: string;
      attempt: number;
    };
    verifierClosureSha256: string;
    candidateInputsSha256: string;
    executionToolchainSha256: string;
  }): Promise<ProofAttemptSnapshot>;
  begin(input: {
    layer: AsyncDataLayer;
    attemptKey: string;
    controllerToken: string;
  }): Promise<ProofAttemptDispatchDecision>;
  settle(input: {
    layer: AsyncDataLayer;
    attemptKey: string;
    controllerToken: string;
    terminalEnvelope: CccCampaignProofTerminalEnvelopeV2;
    workflowFence?: Parameters<ProofExecutionStore["assertCccCampaignWorkflowLeaseFence"]>[0];
    signal?: AbortSignal;
  }): Promise<ProofAttemptSnapshot>;
}>;

type ProofExecutionStore = Pick<
  TaskStore,
  | "getTask"
  | "getCccCampaignContextForTask"
  | "getAsyncLayer"
  | "assertCccCampaignWorkflowLeaseFence"
>;

export interface CreateCccCampaignProofSuiteHandlerInput {
  rootDir: string;
  store: ProofExecutionStore;
  /** Linked planning reviews run after the native proof handler settles its exact candidate. */
  reviewPort?: (handler: WorkflowNodeHandler) => WorkflowNodeHandler;
  proofAttempts?: CccCampaignProofAttemptApi;
  semanticProofAttempts?: CccCampaignSemanticProofAttemptApi;
  runVerification?: (options: RunVerificationOptions) => Promise<VerificationResult>;
  inspectVerifierConfinementReadiness?: () => Promise<VerifierConfinementReadiness>;
  materializeSemanticProof?: (
    input: CccSemanticProofMaterializationInput,
  ) => Promise<CccSemanticProofMaterialization>;
  verifySemanticProofToolchain?: (toolchain: CccPrdProofV2["executionToolchain"]) => Promise<void>;
  /**
   * Readiness gate for the semantic-v2 proof sandbox backend specifically —
   * distinct from `inspectVerifierConfinementReadiness` above, which reports
   * the agent verification-tool sandbox that the v2 path never dispatches
   * into. See docs/plans/2026-09-03-semantic-proof-sandbox-linux-gap.md §4.
   */
  inspectSemanticProofSandboxReadiness?: () => Promise<CccSemanticProofSandboxReadiness>;
  preflightSemanticProofSandbox?: (
    input: CccSemanticProofSandboxPolicyInput,
  ) => void | Promise<void>;
  runSemanticProofSandbox?: (
    input: RunCccSemanticProofSandboxedProcessInput,
  ) => Promise<CccSemanticProofSandboxedProcessResult>;
  engineRootDir?: string;
}

type GitSnapshot = Readonly<{
  targetRoot: string;
  worktreeRoot: string;
  sourceCommit: string;
  sourceTree: string;
  mutationPaths: readonly string[];
}>;

function proofRefusal(message: string, code = "CCC_CAMPAIGN_PROOF_EXECUTION_REFUSED"): never {
  throw new PermanentError(message, code);
}

async function withSemanticProofDeadlineTranslation<T>(
  operation: () => Promise<T>,
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (
      error instanceof CccCampaignProofAttemptLimitError
      && error.reason === "deadline"
    ) {
      proofRefusal(
        "CCC campaign proof deadline has expired",
        CCC_CAMPAIGN_PROOF_DEADLINE_EXPIRED_CODE,
      );
    }
    throw error;
  }
}

function requiredStrings(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || value.length === 0) {
    proofRefusal(`CCC campaign proof suite ${label} must be a non-empty array`);
  }
  const strings = value.map((entry) => {
    if (typeof entry !== "string" || entry.length === 0 || entry !== entry.trim()) {
      proofRefusal(`CCC campaign proof suite ${label} contains a non-canonical value`);
    }
    return entry;
  });
  if (new Set(strings).size !== strings.length) {
    proofRefusal(`CCC campaign proof suite ${label} contains duplicates`);
  }
  return strings;
}

function sameSorted(left: readonly string[], right: readonly string[]): boolean {
  return [...left].sort().join("\0") === [...right].sort().join("\0");
}

function sha256CanonicalStrings(values: readonly string[]): string {
  return createHash("sha256")
    .update(JSON.stringify([...values].sort()), "utf8")
    .digest("hex");
}

function sameCampaign(left: CccCampaignTaskContext, right: CccCampaignTaskContext): boolean {
  return left.projectId === right.projectId
    && left.importId === right.importId
    && left.campaignId === right.campaignId
    && left.idempotencyKey === right.idempotencyKey
    && left.packetHash === right.packetHash
    && left.sidecarHash === right.sidecarHash
    && left.bundleHash === right.bundleHash
    && left.manifestHash === right.manifestHash
    && left.targetRepository.path === right.targetRepository.path
    && left.targetRepository.baseCommit === right.targetRepository.baseCommit;
}

function canonicalGitPath(value: string): string {
  if (
    value.length === 0
    || value.includes("\0")
    || value.includes("\\")
    || isAbsolute(value)
    || posix.normalize(value) !== value
    || value === ".."
    || value.startsWith("../")
  ) {
    proofRefusal(`CCC campaign proof refused non-canonical Git path ${JSON.stringify(value)}`);
  }
  return value;
}

function pathWithinRoot(path: string, root: string): boolean {
  return path === root || path.startsWith(`${root}/`);
}

function scrubGitEnvironment(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const key of [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_COMMON_DIR",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  ]) {
    delete env[key];
  }
  env.GIT_CONFIG_NOSYSTEM = "1";
  env.GIT_CONFIG_GLOBAL = process.platform === "win32" ? "NUL" : "/dev/null";
  return env;
}

async function resolveCccCampaignProofGitBinary(): Promise<string> {
  const candidates = process.platform === "darwin"
    ? ["/usr/bin/git", ...wellKnownGitBinaryPaths().filter((path) => path !== "/usr/bin/git")]
    : wellKnownGitBinaryPaths();
  for (const candidate of candidates) {
    if (!isAbsolute(candidate)) continue;
    try {
      const canonicalPath = await realpath(candidate);
      const metadata = await lstat(canonicalPath);
      if (!metadata.isFile() || metadata.isSymbolicLink()) continue;
      await access(canonicalPath, fsConstants.X_OK);
      return canonicalPath;
    } catch {
      // Try the next controller-known absolute Git location.
    }
  }
  proofRefusal(
    "CCC campaign proof could not resolve a controller-owned Git binary",
    "CCC_CAMPAIGN_PROOF_GIT_REFUSED",
  );
}

async function git(cwd: string, args: readonly string[]): Promise<string> {
  try {
    const gitBinary = await resolveCccCampaignProofGitBinary();
    const { stdout } = await execFile(gitBinary, ["-C", cwd, ...args], {
      encoding: "utf8",
      env: scrubGitEnvironment(),
      maxBuffer: MAX_GIT_OUTPUT_BYTES,
      timeout: GIT_TIMEOUT_MS,
      windowsHide: true,
    });
    return stdout;
  } catch (error) {
    proofRefusal(
      `CCC campaign proof Git check failed (${args[0] ?? "git"}): ${
        error instanceof Error ? error.message : String(error)
      }`,
      "CCC_CAMPAIGN_PROOF_GIT_REFUSED",
    );
  }
}

async function gitObject(cwd: string, revision: string, kind: "commit" | "tree"): Promise<string> {
  const suffix = kind === "commit" ? "^{commit}" : "^{tree}";
  const object = (await git(cwd, ["rev-parse", "--verify", `${revision}${suffix}`])).trim();
  if (!GIT_OBJECT_ID.test(object)) {
    proofRefusal(`CCC campaign proof ${kind} is not a canonical Git object id`);
  }
  return object;
}

async function registeredWorktreePaths(targetRoot: string): Promise<readonly string[]> {
  const output = await git(targetRoot, ["worktree", "list", "--porcelain"]);
  const paths: string[] = [];
  for (const line of output.split("\n")) {
    if (!line.startsWith("worktree ")) continue;
    paths.push(await realpath(line.slice("worktree ".length)));
  }
  return paths;
}

async function assertAncestor(cwd: string, ancestor: string, descendant: string, label: string): Promise<void> {
  try {
    const gitBinary = await resolveCccCampaignProofGitBinary();
    await execFile(gitBinary, ["-C", cwd, "merge-base", "--is-ancestor", ancestor, descendant], {
      env: scrubGitEnvironment(),
      maxBuffer: MAX_GIT_OUTPUT_BYTES,
      timeout: GIT_TIMEOUT_MS,
      windowsHide: true,
    });
  } catch {
    proofRefusal(
      `CCC campaign proof final commit does not integrate ${label} ${ancestor}`,
      "CCC_CAMPAIGN_PROOF_INTEGRATION_REFUSED",
    );
  }
}

async function taskCommit(
  task: TaskDetail,
  targetRoot: string,
  finalCommit: string,
): Promise<string> {
  if (task.id === undefined) {
    proofRefusal("CCC campaign proof task identity is missing");
  }
  if (task.worktree) {
    const worktree = await realpath(task.worktree).catch(() => undefined);
    if (!worktree) {
      proofRefusal(`CCC campaign proof task ${task.id} worktree is missing`);
    }
    const status = await git(worktree, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]);
    if (status.length > 0) {
      proofRefusal(
        `CCC campaign proof task ${task.id} worktree has uncommitted changes`,
        "CCC_CAMPAIGN_PROOF_DIRTY_WORKTREE",
      );
    }
    return gitObject(worktree, "HEAD", "commit");
  }
  const mergeCommit = task.mergeDetails?.commitSha;
  if (typeof mergeCommit === "string" && GIT_OBJECT_ID.test(mergeCommit)) {
    return gitObject(targetRoot, mergeCommit, "commit");
  }
  if (typeof task.branch === "string" && task.branch.length > 0) {
    return gitObject(targetRoot, task.branch, "commit");
  }
  if (task.id && finalCommit) {
    proofRefusal(`CCC campaign proof cannot resolve campaign-created commit for task ${task.id}`);
  }
  return finalCommit;
}

async function inspectFinalGit(
  rootDir: string,
  finalTask: TaskDetail,
  campaign: CccCampaignTaskContext,
  tasks: readonly TaskDetail[],
  contexts: readonly CccCampaignTaskContext[],
): Promise<GitSnapshot> {
  if (!finalTask.worktree) {
    proofRefusal("CCC campaign proof integration task has no isolated worktree");
  }
  const [targetRoot, campaignTargetRoot, worktreeRoot] = await Promise.all([
    realpath(rootDir),
    realpath(campaign.targetRepository.path),
    realpath(finalTask.worktree),
  ]);
  if (targetRoot !== campaignTargetRoot) {
    proofRefusal("CCC campaign proof target repository differs from admitted custody");
  }
  if (worktreeRoot === targetRoot) {
    proofRefusal("CCC campaign proof requires an isolated task worktree");
  }
  const registered = await registeredWorktreePaths(targetRoot);
  if (!registered.includes(worktreeRoot)) {
    proofRefusal("CCC campaign proof integration worktree is not registered by the target repository");
  }
  const clean = await git(worktreeRoot, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]);
  if (clean.length > 0) {
    proofRefusal(
      "CCC campaign proof integration worktree has uncommitted changes",
      "CCC_CAMPAIGN_PROOF_DIRTY_WORKTREE",
    );
  }
  const sourceCommit = await gitObject(worktreeRoot, "HEAD", "commit");
  const sourceTree = await gitObject(worktreeRoot, "HEAD", "tree");
  const expectedBase = await gitObject(targetRoot, campaign.targetRepository.baseCommit, "commit");
  if (expectedBase !== campaign.targetRepository.baseCommit) {
    proofRefusal("CCC campaign proof target base differs from imported campaign custody");
  }
  if (sourceCommit === expectedBase) {
    proofRefusal(
      "CCC campaign proof requires a commit created by the campaign",
      "CCC_CAMPAIGN_PROOF_COMMIT_REQUIRED",
    );
  }
  await assertAncestor(worktreeRoot, expectedBase, sourceCommit, "campaign base");

  for (const task of tasks) {
    const commit = await taskCommit(task, targetRoot, sourceCommit);
    if (commit === expectedBase) {
      proofRefusal(
        `CCC campaign proof task ${task.id} has no campaign-created commit`,
        "CCC_CAMPAIGN_PROOF_COMMIT_REQUIRED",
      );
    }
    await assertAncestor(worktreeRoot, commit, sourceCommit, `task ${task.id}`);
  }

  const rawPaths = await git(worktreeRoot, [
    "diff",
    "--name-only",
    "-z",
    "--diff-filter=ACDMRTUXB",
    expectedBase,
    sourceCommit,
    "--",
  ]);
  const mutationPaths = rawPaths.split("\0").filter(Boolean).map(canonicalGitPath);
  if (mutationPaths.length === 0) {
    proofRefusal(
      "CCC campaign proof commit contains no source changes",
      "CCC_CAMPAIGN_PROOF_COMMIT_REQUIRED",
    );
  }
  const routeRoots = contexts
    .flatMap(({ route }) => route.allowedWriteRoots ?? [])
    .map(canonicalGitPath);
  if (routeRoots.length === 0) {
    proofRefusal(
      "CCC campaign proof has no route-scoped source write roots",
      "CCC_CAMPAIGN_PROOF_FOREIGN_PATH",
    );
  }
  for (const path of mutationPaths) {
    if (!routeRoots.some((root) => pathWithinRoot(path, root))) {
      proofRefusal(
        `CCC campaign proof commit changes path outside task ownership ${path}`,
        "CCC_CAMPAIGN_PROOF_FOREIGN_PATH",
      );
    }
  }
  return {
    targetRoot,
    worktreeRoot,
    sourceCommit,
    sourceTree,
    mutationPaths: Object.freeze([...new Set(mutationPaths)].sort()),
  };
}

async function inspectTaskGit(
  rootDir: string,
  store: ProofExecutionStore,
  task: TaskDetail,
  campaign: CccCampaignTaskContext,
): Promise<GitSnapshot> {
  if (!task.worktree) {
    proofRefusal("CCC campaign task proof has no isolated worktree");
  }
  const [targetRoot, campaignTargetRoot, worktreeRoot] = await Promise.all([
    realpath(rootDir),
    realpath(campaign.targetRepository.path),
    realpath(task.worktree),
  ]);
  if (targetRoot !== campaignTargetRoot) {
    proofRefusal("CCC campaign task proof target repository differs from admitted custody");
  }
  if (worktreeRoot === targetRoot) {
    proofRefusal("CCC campaign task proof requires an isolated task worktree");
  }
  const registered = await registeredWorktreePaths(targetRoot);
  if (!registered.includes(worktreeRoot)) {
    proofRefusal("CCC campaign task proof worktree is not registered by the target repository");
  }
  const clean = await git(worktreeRoot, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]);
  if (clean.length > 0) {
    proofRefusal(
      "CCC campaign task proof worktree has uncommitted changes",
      "CCC_CAMPAIGN_PROOF_DIRTY_WORKTREE",
    );
  }
  const sourceCommit = await gitObject(worktreeRoot, "HEAD", "commit");
  const sourceTree = await gitObject(worktreeRoot, "HEAD", "tree");
  const expectedBase = await gitObject(targetRoot, campaign.targetRepository.baseCommit, "commit");
  if (expectedBase !== campaign.targetRepository.baseCommit) {
    proofRefusal("CCC campaign task proof target base differs from imported campaign custody");
  }
  const expectedStart = await resolveCccCampaignExpectedStartCommit({
    store,
    targetRoot,
    task,
    frozenBase: expectedBase,
    refusalLabel: "CCC campaign task proof",
    refuse: (message) => proofRefusal(
      message,
      "CCC_CAMPAIGN_PROOF_INTEGRATION_REFUSED",
    ),
  });
  if (sourceCommit === expectedStart.commit) {
    proofRefusal(
      expectedStart.reference === "frozen-base"
        ? "CCC campaign task proof requires a commit created by the campaign"
        : "CCC campaign task proof requires a commit created by the campaign task after its expected dependency start",
      "CCC_CAMPAIGN_PROOF_COMMIT_REQUIRED",
    );
  }
  await assertAncestor(worktreeRoot, expectedBase, sourceCommit, "campaign base");
  if (expectedStart.commit !== expectedBase) {
    await assertAncestor(
      worktreeRoot,
      expectedStart.commit,
      sourceCommit,
      "task dependency start",
    );
  }
  const rawPaths = await git(worktreeRoot, [
    "diff",
    "--name-only",
    "-z",
    "--diff-filter=ACDMRTUXB",
    expectedStart.commit,
    sourceCommit,
    "--",
  ]);
  const mutationPaths = rawPaths.split("\0").filter(Boolean).map(canonicalGitPath);
  if (mutationPaths.length === 0) {
    proofRefusal(
      "CCC campaign task proof commit contains no source changes",
      "CCC_CAMPAIGN_PROOF_COMMIT_REQUIRED",
    );
  }
  const routeRoots = (campaign.route.allowedWriteRoots ?? []).map(canonicalGitPath);
  if (routeRoots.length === 0) {
    proofRefusal(
      "CCC campaign task proof has no route-scoped source write roots",
      "CCC_CAMPAIGN_PROOF_FOREIGN_PATH",
    );
  }
  for (const path of mutationPaths) {
    if (!routeRoots.some((root) => pathWithinRoot(path, root))) {
      proofRefusal(
        `CCC campaign task proof commit changes path outside task ownership ${path}`,
        "CCC_CAMPAIGN_PROOF_FOREIGN_PATH",
      );
    }
  }
  return {
    targetRoot,
    worktreeRoot,
    sourceCommit,
    sourceTree,
    mutationPaths: Object.freeze([...new Set(mutationPaths)].sort()),
  };
}

async function verifierPreservedGitSnapshot(snapshot: GitSnapshot): Promise<boolean> {
  const [status, sourceCommit, sourceTree] = await Promise.all([
    git(snapshot.worktreeRoot, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]),
    gitObject(snapshot.worktreeRoot, "HEAD", "commit"),
    gitObject(snapshot.worktreeRoot, "HEAD", "tree"),
  ]);
  return status.length === 0
    && sourceCommit === snapshot.sourceCommit
    && sourceTree === snapshot.sourceTree;
}

function workItemFence(context: WorkflowNodeExecutionContext) {
  const fence = context.execution?.executionFence;
  if (
    !fence
    || typeof fence.workItemId !== "string"
    || fence.workItemId.length === 0
    || typeof fence.leaseOwner !== "string"
    || fence.leaseOwner.length === 0
    || typeof fence.runId !== "string"
    || fence.runId.length === 0
    || !Number.isSafeInteger(fence.attempt)
    || fence.attempt < 1
  ) {
    proofRefusal(
      "CCC campaign proof execution requires a sealed work-item fence",
      "CCC_CAMPAIGN_PROOF_FENCE_REFUSED",
    );
  }
  return {
    workItemId: fence.workItemId,
    leaseOwner: fence.leaseOwner,
    runId: fence.runId,
    attempt: fence.attempt,
  };
}

function sealedPythonHome(
  python: NonNullable<CccSemanticProofMaterialization["sealedExecutionToolchain"]["python"]>,
): string {
  const pythonHomeRoot = python.runtimeManifest.pythonHomeRoot;
  if (!pythonHomeRoot) {
    proofRefusal(
      "CCC campaign Python semantic proof has no sealed stdlib runtime entry",
      "CCC_CAMPAIGN_PROOF_CUSTODY_REFUSED",
    );
  }
  return pythonHomeRoot;
}

async function assertLiveWorkItemFence(
  store: ProofExecutionStore,
  originTaskId: string,
  fence: ReturnType<typeof workItemFence>,
): Promise<void> {
  try {
    await store.assertCccCampaignWorkflowLeaseFence({
      workItemId: fence.workItemId,
      originTaskId,
      leaseOwner: fence.leaseOwner,
      attempt: fence.attempt,
      runId: fence.runId,
    });
  } catch {
    proofRefusal(
      `CCC campaign proof work-item lease is no longer live for ${fence.workItemId}`,
      "CCC_CAMPAIGN_PROOF_FENCE_REFUSED",
    );
  }
}

function verificationTimeoutMs(
  campaign: CccCampaignTaskContext,
  context: WorkflowNodeExecutionContext,
): number {
  const configured = Number(
    (context.settings as { verificationCommandTimeoutMs?: unknown } | undefined)
      ?.verificationCommandTimeoutMs,
  );
  const configuredMs = Number.isFinite(configured) && configured > 0
    ? configured
    : 300_000;
  const deadlineRemaining = Date.parse(campaign.campaignDeadlineAt) - Date.now();
  if (!Number.isFinite(deadlineRemaining) || deadlineRemaining <= 0) {
    proofRefusal(
      "CCC campaign proof deadline has expired",
      CCC_CAMPAIGN_PROOF_DEADLINE_EXPIRED_CODE,
    );
  }
  return Math.max(
    1,
    Math.min(configuredMs, deadlineRemaining, MAX_TIMEOUT_SEC * 1_000),
  );
}

function defaultProofAttempts(): CccCampaignProofAttemptApi {
  return {
    reserve: (input) =>
      reserveCccCampaignProofAttempt(input) as Promise<ProofAttemptSnapshot>,
    begin: (input) =>
      beginCccCampaignProofAttemptDispatch(input) as Promise<ProofAttemptDispatchDecision>,
    settle: (input) =>
      settleCccCampaignProofAttempt(input) as Promise<ProofAttemptSnapshot>,
  };
}

function defaultSemanticProofAttempts(): CccCampaignSemanticProofAttemptApi {
  return {
    reserve: (input) => reserveCccCampaignProofAttempt(input) as Promise<ProofAttemptSnapshot>,
    begin: (input) =>
      beginCccCampaignProofAttemptDispatch(input) as Promise<ProofAttemptDispatchDecision>,
    settle: (input) => settleCccCampaignProofAttempt(input) as Promise<ProofAttemptSnapshot>,
  };
}

function terminalAttemptResult(attempt: ProofAttemptSnapshot, proofId: string): WorkflowNodeResult | undefined {
  if (attempt.state === "committed") return undefined;
  if (attempt.state === "proved_failed") {
    return { outcome: "failure", value: `ccc-proof-failed:${proofId}` };
  }
  if (attempt.state === "dispatched_unknown") {
    proofRefusal(
      `CCC campaign proof ${proofId} has an uncertain dispatched verifier effect`,
      "CCC_CAMPAIGN_PROOF_DISPATCH_UNKNOWN",
    );
  }
  return undefined;
}

type SemanticProofExecution = Readonly<{
  phase: CccPrdProofPhase;
  proofIds: readonly string[];
  nativeTaskId: string;
  campaign: CccCampaignTaskContext;
  snapshot: GitSnapshot;
  candidateOwnershipRoots: readonly string[];
  verifierDisjointRoots: readonly string[];
}>;

function requiredCanonicalString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0 || value !== value.trim()) {
    proofRefusal(`CCC campaign semantic proof ${label} must be a canonical string`);
  }
  return value;
}

function v2ProofCatalog(campaign: CccCampaignTaskContext): readonly CccPrdProofV2[] {
  if (
    !Array.isArray(campaign.proofs)
    || campaign.proofs.length === 0
    || campaign.proofs.some((proof) => proof.schema !== "ccc-prd.proof.v2")
  ) {
    proofRefusal("CCC campaign semantic proof node requires one semantic proof v2 catalog");
  }
  const proofs = campaign.proofs as CccPrdProofV2[];
  const ids = proofs.map(({ id }) => id);
  if (new Set(ids).size !== ids.length) {
    proofRefusal("CCC campaign semantic proof catalog contains duplicate proof ids");
  }
  return proofs;
}

function campaignModelWriteRoots(campaign: CccCampaignTaskContext): readonly string[] {
  return Object.freeze([
    ...new Set(campaign.executionPolicy.routes.flatMap((route) => [
      ...(route.ownedPaths ?? []),
      ...(route.allowedWriteRoots ?? []),
    ]).map(canonicalGitPath)),
  ].sort());
}

async function taskProofCandidateRoots(
  store: ProofExecutionStore,
  task: TaskDetail,
  campaign: CccCampaignTaskContext,
): Promise<readonly string[]> {
  const contexts = [campaign];
  const pending = [...(task.dependencies ?? [])];
  const visited = new Set<string>([task.id]);

  while (pending.length > 0) {
    const taskId = pending.shift()!;
    if (visited.has(taskId)) continue;
    visited.add(taskId);
    const [predecessor, predecessorCampaign] = await Promise.all([
      store.getTask(taskId),
      store.getCccCampaignContextForTask(taskId),
    ]);
    if (
      predecessor.id !== taskId
      || !predecessorCampaign
      || predecessorCampaign.taskId !== taskId
      || predecessorCampaign.route.taskId !== predecessorCampaign.semanticTaskId
      || !sameCampaign(campaign, predecessorCampaign)
    ) {
      proofRefusal(
        `CCC campaign task proof dependency custody is missing or belongs to another campaign: ${taskId}`,
        "CCC_CAMPAIGN_PROOF_INTEGRATION_REFUSED",
      );
    }
    contexts.push(predecessorCampaign);
    pending.push(...(predecessor.dependencies ?? []));
  }

  return Object.freeze([
    ...new Set(contexts.flatMap(({ route }) => [
      ...(route.ownedPaths ?? []),
      ...(route.allowedWriteRoots ?? []),
    ]).map(canonicalGitPath)),
  ].sort());
}

async function resolveSemanticProofExecution(
  input: CreateCccCampaignProofSuiteHandlerInput,
  node: Parameters<WorkflowNodeHandler>[0],
  context: WorkflowNodeExecutionContext,
): Promise<SemanticProofExecution> {
  const config = node.config;
  if (!config) {
    proofRefusal("CCC campaign semantic proof node configuration is missing");
  }
  const phase = config.cccProofPhase;
  if (phase !== "task" && phase !== "final_integrated") {
    proofRefusal("CCC campaign semantic proof node has an unsupported phase");
  }
  const proofIds = requiredStrings(config.cccProofIds, "proof ids");
  if (phase === "task") {
    if (config.cccProofGate !== true || config.cccProofSuite === true) {
      proofRefusal("CCC campaign task proof phase requires exactly one task proof gate");
    }
    const semanticTaskId = requiredCanonicalString(
      config.cccPrdTaskId,
      "task semantic identity",
    );
    const nativeTaskId = requiredCanonicalString(
      config.cccNativeTaskId ?? semanticTaskId,
      "task native identity",
    );
    if (
      context.execution?.semanticTaskId !== semanticTaskId
      || context.execution?.nativeTaskId !== nativeTaskId
    ) {
      proofRefusal("CCC campaign task proof identity does not match sealed execution");
    }
    const [task, campaign] = await Promise.all([
      input.store.getTask(nativeTaskId),
      input.store.getCccCampaignContextForTask(nativeTaskId),
    ]);
    if (
      !campaign
      || campaign.taskId !== nativeTaskId
      || campaign.semanticTaskId !== semanticTaskId
      || campaign.route.taskId !== semanticTaskId
    ) {
      proofRefusal("CCC campaign task proof custody does not match the sealed task identity");
    }
    const catalog = v2ProofCatalog(campaign);
    const expectedProofIds = campaign.proofIds.filter((proofId) =>
      catalog.some((proof) => proof.id === proofId && proof.phases.includes("task")));
    if (!sameSorted(proofIds, expectedProofIds)) {
      proofRefusal("CCC campaign task proof gate must execute its exact admitted task proof set");
    }
    const snapshot = await inspectTaskGit(input.rootDir, input.store, task, campaign);
    const candidateOwnershipRoots = await taskProofCandidateRoots(
      input.store,
      task,
      campaign,
    );
    return {
      phase,
      proofIds: Object.freeze([...proofIds]),
      nativeTaskId,
      campaign,
      snapshot,
      // Proof inputs may read already-committed outputs from prerequisite tasks.
      // Source mutation custody remains task-local in inspectTaskGit above.
      candidateOwnershipRoots,
      verifierDisjointRoots: campaignModelWriteRoots(campaign),
    };
  }

  if (config.cccProofSuite !== true || config.cccProofGate === true) {
    proofRefusal("CCC campaign final-integrated proof phase requires exactly one proof suite");
  }
  const semanticTaskIds = requiredStrings(config.cccPrdTaskIds, "semantic task ids");
  const nativeTaskIds = config.cccNativeTaskIds === undefined
    ? semanticTaskIds
    : requiredStrings(config.cccNativeTaskIds, "native task ids");
  const finalSemanticTaskId = requiredCanonicalString(
    config.cccPrdTaskId,
    "final semantic identity",
  );
  const finalNativeTaskId = requiredCanonicalString(
    config.cccNativeTaskId ?? finalSemanticTaskId,
    "final native identity",
  );
  if (
    nativeTaskIds.length !== semanticTaskIds.length
    || semanticTaskIds.indexOf(finalSemanticTaskId) < 0
    || nativeTaskIds[semanticTaskIds.indexOf(finalSemanticTaskId)] !== finalNativeTaskId
    || context.execution?.semanticTaskId !== finalSemanticTaskId
    || context.execution?.nativeTaskId !== finalNativeTaskId
  ) {
    proofRefusal("CCC campaign final proof task identity does not match sealed execution");
  }
  const tasks = await Promise.all(nativeTaskIds.map((taskId) => input.store.getTask(taskId)));
  const loadedContexts = await Promise.all(nativeTaskIds.map((taskId) =>
    input.store.getCccCampaignContextForTask(taskId)));
  if (loadedContexts.some((campaign) => campaign == null)) {
    proofRefusal("CCC campaign final proof task custody is missing");
  }
  const campaigns = loadedContexts as CccCampaignTaskContext[];
  const mappingDrift = campaigns.some((candidate, index) => (
    candidate.taskId !== nativeTaskIds[index]
    || candidate.semanticTaskId !== semanticTaskIds[index]
    || candidate.route.taskId !== semanticTaskIds[index]
  ));
  const campaign = campaigns.find(({ taskId }) => taskId === finalNativeTaskId);
  if (
    mappingDrift
    || !campaign
    || campaigns.some((candidate) => !sameCampaign(campaign, candidate))
  ) {
    proofRefusal("CCC campaign final proof tasks do not share one exact imported campaign");
  }
  const catalog = v2ProofCatalog(campaign);
  const expectedProofIds = catalog
    .filter((proof) => proof.phases.includes("final_integrated"))
    .map(({ id }) => id);
  if (!sameSorted(proofIds, expectedProofIds)) {
    proofRefusal("CCC campaign final proof suite must execute its exact final-integrated proof set");
  }
  const finalTask = tasks.find(({ id }) => id === finalNativeTaskId);
  if (!finalTask) {
    proofRefusal("CCC campaign final proof integration task is missing");
  }
  const snapshot = await inspectFinalGit(input.rootDir, finalTask, campaign, tasks, campaigns);
  return {
    phase,
    proofIds: Object.freeze([...proofIds]),
    nativeTaskId: finalNativeTaskId,
    campaign,
    snapshot,
    candidateOwnershipRoots: Object.freeze(
      campaigns.flatMap(({ route }) => route.allowedWriteRoots ?? []).map(canonicalGitPath),
    ),
    verifierDisjointRoots: campaignModelWriteRoots(campaign),
  };
}

function semanticProofDigests(proof: CccPrdProofV2) {
  const admission = proof.admission;
  const digests = computeCccPrdProofV2AdmissionDigests(proof);
  if (
    !admission
    || admission.schema !== "ccc-prd.proof-admission.v2"
    || admission.definitionSha256 !== computeCccPrdProofDefinitionSha256(proof)
    || admission.verifierClosureSha256 !== digests.verifierClosureSha256
    || admission.candidateInputsSha256 !== digests.candidateInputsSha256
    || admission.executionToolchainSha256 !== digests.executionToolchainSha256
  ) {
    proofRefusal(
      `CCC campaign semantic proof ${proof.id} admission custody is stale`,
      "CCC_CAMPAIGN_PROOF_CUSTODY_REFUSED",
    );
  }
  return digests;
}

function assertSemanticProofCandidateOwnership(
  proof: CccPrdProofV2,
  roots: readonly string[],
): void {
  if (roots.length === 0) {
    proofRefusal(
      `CCC campaign semantic proof ${proof.id} has no model-write ownership roots`,
      "CCC_CAMPAIGN_PROOF_FOREIGN_PATH",
    );
  }
  for (const rawPath of proof.candidateInputs) {
    const path = canonicalGitPath(rawPath);
    if (!roots.some((root) => pathWithinRoot(path, root))) {
      proofRefusal(
        `CCC campaign semantic proof ${proof.id} candidate is outside task ownership ${path}`,
        "CCC_CAMPAIGN_PROOF_FOREIGN_PATH",
      );
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  return actual.length === expected.length
    && actual.every((key, index) => key === expected[index]);
}

export function exactEvidenceResults(
  value: unknown,
  idKey: "clauseId" | "caseId" | "controlId",
  expectedIds: readonly string[],
): boolean {
  if (!Array.isArray(value) || value.length !== expectedIds.length) return false;
  const observed: string[] = [];
  for (const entry of value) {
    if (
      !isRecord(entry)
      || !hasExactKeys(entry, [idKey, "passed"])
      || typeof entry[idKey] !== "string"
      || typeof entry.passed !== "boolean"
    ) {
      return false;
    }
    observed.push(entry[idKey] as string);
  }
  const expected = [...expectedIds].sort();
  observed.sort();
  return observed.every((id, index) => id === expected[index]);
}

function canonicalEvidenceResults<T extends Record<string, unknown>>(
  value: readonly T[],
  idKey: "clauseId" | "caseId" | "controlId",
): readonly T[] {
  return Object.freeze([...value].sort((left, right) => {
    const leftId = left[idKey] as string;
    const rightId = right[idKey] as string;
    return leftId < rightId ? -1 : leftId > rightId ? 1 : 0;
  }));
}

type SemanticProofEvidenceMismatchReason =
  | "not-single-json-line"
  | "not-json"
  | "not-canonical-json"
  | "unexpected-keys"
  | "schema-mismatch"
  | "proof-id-mismatch"
  | "phase-mismatch"
  | "source-commit-mismatch"
  | "source-tree-mismatch"
  | "passed-not-boolean"
  | "clause-results-mismatch"
  | "positive-case-results-mismatch"
  | "negative-control-results-mismatch"
  | "aggregate-passed-inconsistent";

const SEMANTIC_PROOF_DETAIL_MAX_CHARS = 200;
const SEMANTIC_PROOF_DETAIL_MAX_ELEMENTS = 8;
const SEMANTIC_PROOF_DETAIL_IDENTIFIER_PATTERN = /^[A-Za-z0-9._:/-]{1,200}$/;

function truncateSemanticProofDetail(value: string): string {
  return value.length > SEMANTIC_PROOF_DETAIL_MAX_CHARS
    ? `${value.slice(0, SEMANTIC_PROOF_DETAIL_MAX_CHARS - 1)}…`
    : value;
}

function isSemanticProofDetailShaped(value: unknown): value is string {
  return typeof value === "string" && SEMANTIC_PROOF_DETAIL_IDENTIFIER_PATTERN.test(value);
}

function semanticProofDetailFromScalar(value: unknown): string | undefined {
  return isSemanticProofDetailShaped(value) ? truncateSemanticProofDetail(value) : undefined;
}

function semanticProofDetailFromIdList(ids: readonly unknown[] | undefined): string | undefined {
  if (!ids || ids.length === 0 || ids.length > SEMANTIC_PROOF_DETAIL_MAX_ELEMENTS) return undefined;
  if (!ids.every(isSemanticProofDetailShaped)) return undefined;
  return truncateSemanticProofDetail([...(ids as string[])].sort().join(","));
}

function extractEvidenceResultIds(
  value: unknown,
  idKey: "clauseId" | "caseId" | "controlId",
): readonly string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const ids: string[] = [];
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry[idKey] !== "string") return undefined;
    ids.push(entry[idKey] as string);
  }
  return ids;
}

class SemanticProofEvidenceMismatchError extends Error {
  readonly reason: SemanticProofEvidenceMismatchReason;
  readonly expected?: string;
  readonly observed?: string;

  constructor(
    message: string,
    reason: SemanticProofEvidenceMismatchReason,
    details: { expected?: string; observed?: string } = {},
  ) {
    super(message);
    this.name = "SemanticProofEvidenceMismatchError";
    this.reason = reason;
    if (details.expected !== undefined) this.expected = details.expected;
    if (details.observed !== undefined) this.observed = details.observed;
  }
}

const SEMANTIC_PROOF_EVIDENCE_EXPECTED_KEYS = [
  "schema",
  "proofId",
  "phase",
  "sourceCommit",
  "sourceTree",
  "passed",
  "clauseResults",
  "positiveCaseResults",
  "negativeControlResults",
] as const;

function parseSemanticProofEvidence(
  stdout: string,
  proof: CccPrdProofV2,
  phase: CccPrdProofPhase,
  snapshot: GitSnapshot,
): CccCampaignProofEvidenceV2 {
  const payload = stdout.endsWith("\n") ? stdout.slice(0, -1) : stdout;
  if (payload.length === 0 || payload.includes("\n")) {
    throw new SemanticProofEvidenceMismatchError(
      "semantic proof stdout is not one JSON object",
      "not-single-json-line",
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    // The stdout contract requires exact-JSON output; a syntax failure here
    // means the verifier never emitted JSON at all (e.g. a human-readable
    // summary line), which is a distinct defect from a successful parse that
    // is merely non-canonical (extra whitespace, key order, ...). Collapsing
    // both into "not-canonical-json" hid the real production defect (a
    // harness that never emits JSON, in any circumstance) behind a warning
    // that reads as a formatting nit. See docs/plans/2026-09-03-ccc-gate3-campaign-ledger.md
    // halt ten (2026-09-06 ~04:50Z).
    throw new SemanticProofEvidenceMismatchError(
      "semantic proof stdout is not JSON",
      "not-json",
    );
  }
  if (!isRecord(parsed)) {
    throw new SemanticProofEvidenceMismatchError(
      "semantic proof evidence identity or result sets are malformed",
      "unexpected-keys",
    );
  }
  if (!hasExactKeys(parsed, SEMANTIC_PROOF_EVIDENCE_EXPECTED_KEYS)) {
    throw new SemanticProofEvidenceMismatchError(
      "semantic proof evidence identity or result sets are malformed",
      "unexpected-keys",
      {
        expected: semanticProofDetailFromIdList(SEMANTIC_PROOF_EVIDENCE_EXPECTED_KEYS),
        observed: semanticProofDetailFromIdList(Object.keys(parsed)),
      },
    );
  }
  if (canonicalCccPrdJson(parsed) !== payload) {
    throw new SemanticProofEvidenceMismatchError(
      "semantic proof evidence identity or result sets are malformed",
      "not-canonical-json",
    );
  }
  if (parsed.schema !== "ccc-prd.proof-evidence.v2") {
    throw new SemanticProofEvidenceMismatchError(
      "semantic proof evidence identity or result sets are malformed",
      "schema-mismatch",
      {
        expected: semanticProofDetailFromScalar("ccc-prd.proof-evidence.v2"),
        observed: semanticProofDetailFromScalar(parsed.schema),
      },
    );
  }
  if (parsed.proofId !== proof.id) {
    throw new SemanticProofEvidenceMismatchError(
      "semantic proof evidence identity or result sets are malformed",
      "proof-id-mismatch",
      {
        expected: semanticProofDetailFromScalar(proof.id),
        observed: semanticProofDetailFromScalar(parsed.proofId),
      },
    );
  }
  if (parsed.phase !== phase) {
    throw new SemanticProofEvidenceMismatchError(
      "semantic proof evidence identity or result sets are malformed",
      "phase-mismatch",
      {
        expected: semanticProofDetailFromScalar(phase),
        observed: semanticProofDetailFromScalar(parsed.phase),
      },
    );
  }
  if (parsed.sourceCommit !== snapshot.sourceCommit) {
    throw new SemanticProofEvidenceMismatchError(
      "semantic proof evidence identity or result sets are malformed",
      "source-commit-mismatch",
      {
        expected: semanticProofDetailFromScalar(snapshot.sourceCommit),
        observed: semanticProofDetailFromScalar(parsed.sourceCommit),
      },
    );
  }
  if (parsed.sourceTree !== snapshot.sourceTree) {
    throw new SemanticProofEvidenceMismatchError(
      "semantic proof evidence identity or result sets are malformed",
      "source-tree-mismatch",
      {
        expected: semanticProofDetailFromScalar(snapshot.sourceTree),
        observed: semanticProofDetailFromScalar(parsed.sourceTree),
      },
    );
  }
  if (typeof parsed.passed !== "boolean") {
    throw new SemanticProofEvidenceMismatchError(
      "semantic proof evidence identity or result sets are malformed",
      "passed-not-boolean",
    );
  }
  if (!exactEvidenceResults(parsed.clauseResults, "clauseId", proof.clauseIds)) {
    throw new SemanticProofEvidenceMismatchError(
      "semantic proof evidence identity or result sets are malformed",
      "clause-results-mismatch",
      {
        expected: semanticProofDetailFromIdList(proof.clauseIds),
        observed: semanticProofDetailFromIdList(
          extractEvidenceResultIds(parsed.clauseResults, "clauseId"),
        ),
      },
    );
  }
  const positiveCaseIds = proof.positiveCases.map(({ id }) => id);
  if (!exactEvidenceResults(parsed.positiveCaseResults, "caseId", positiveCaseIds)) {
    throw new SemanticProofEvidenceMismatchError(
      "semantic proof evidence identity or result sets are malformed",
      "positive-case-results-mismatch",
      {
        expected: semanticProofDetailFromIdList(positiveCaseIds),
        observed: semanticProofDetailFromIdList(
          extractEvidenceResultIds(parsed.positiveCaseResults, "caseId"),
        ),
      },
    );
  }
  const negativeControlIds = proof.negativeControls.map(({ id }) => id);
  if (!exactEvidenceResults(parsed.negativeControlResults, "controlId", negativeControlIds)) {
    throw new SemanticProofEvidenceMismatchError(
      "semantic proof evidence identity or result sets are malformed",
      "negative-control-results-mismatch",
      {
        expected: semanticProofDetailFromIdList(negativeControlIds),
        observed: semanticProofDetailFromIdList(
          extractEvidenceResultIds(parsed.negativeControlResults, "controlId"),
        ),
      },
    );
  }
  const resultEntries = [
    ...(parsed.clauseResults as Array<{ passed: boolean }>),
    ...(parsed.positiveCaseResults as Array<{ passed: boolean }>),
    ...(parsed.negativeControlResults as Array<{ passed: boolean }>),
  ];
  if (parsed.passed !== resultEntries.every(({ passed }) => passed)) {
    throw new SemanticProofEvidenceMismatchError(
      "semantic proof aggregate result is inconsistent",
      "aggregate-passed-inconsistent",
    );
  }
  return Object.freeze({
    ...parsed,
    clauseResults: canonicalEvidenceResults(
      parsed.clauseResults as CccCampaignProofEvidenceV2["clauseResults"],
      "clauseId",
    ),
    positiveCaseResults: canonicalEvidenceResults(
      parsed.positiveCaseResults as CccCampaignProofEvidenceV2["positiveCaseResults"],
      "caseId",
    ),
    negativeControlResults: canonicalEvidenceResults(
      parsed.negativeControlResults as CccCampaignProofEvidenceV2["negativeControlResults"],
      "controlId",
    ),
  }) as CccCampaignProofEvidenceV2;
}

function semanticProofEvidenceMismatchWarning(
  reason: SemanticProofEvidenceMismatchReason,
  expected?: string,
  observed?: string,
): string {
  let warning = `proof-evidence ${reason}`;
  if (expected !== undefined) warning += ` expected=${expected}`;
  if (observed !== undefined) warning += ` observed=${observed}`;
  return warning;
}

function semanticProofParseFailureWarning(error: unknown): string {
  if (error instanceof SemanticProofEvidenceMismatchError) {
    return semanticProofEvidenceMismatchWarning(error.reason, error.expected, error.observed);
  }
  // parseSemanticProofEvidence never lets a bare JSON.parse SyntaxError escape
  // (it is caught and re-thrown as SemanticProofEvidenceMismatchError with
  // reason "not-json" above); this branch is a defensive fallback only, for
  // any caller that hands this function an error parseSemanticProofEvidence
  // did not itself produce.
  return semanticProofEvidenceMismatchWarning(
    error instanceof SyntaxError ? "not-json" : "not-single-json-line",
  );
}

function terminalEnvelopeBase(
  proof: CccPrdProofV2,
  phase: CccPrdProofPhase,
  snapshot: GitSnapshot,
  result: CccSemanticProofSandboxedProcessResult,
  durationMs: number,
) {
  return {
    schema: CCC_PRD_PROOF_TERMINAL_ENVELOPE_V2_SCHEMA_VERSION,
    proofId: proof.id,
    phase,
    sourceCommit: snapshot.sourceCommit,
    sourceTree: snapshot.sourceTree,
    exitCode: result.exitCode,
    durationMs,
    stdoutSha256: result.stdoutSha256,
    stderrSha256: result.stderrSha256,
    changedPathsSha256: sha256CanonicalStrings(snapshot.mutationPaths),
    stdoutTail: result.stdout.slice(-PROOF_OUTPUT_TAIL_CHARS),
    stderrTail: result.stderr.slice(-PROOF_OUTPUT_TAIL_CHARS),
    timedOut: result.timedOut,
    killed: result.killed,
    warnings: Object.freeze([] as string[]),
  } as const;
}

function executionRefusalCode(
  result: CccSemanticProofSandboxedProcessResult,
): CccCampaignProofExecutionRefusalCode | undefined {
  if (
    result.outputOverLimit
    || Buffer.byteLength(result.stdout, "utf8") + Buffer.byteLength(result.stderr, "utf8")
      > MAX_SEMANTIC_PROOF_OUTPUT_BYTES
  ) return "output_over_limit";
  if (result.timedOut) return "timeout";
  if (result.killed) return "killed";
  if (result.spawnError) return "spawn_refused";
  if (result.stdout.length === 0) return "no_output";
  return undefined;
}

function executionRefusedEnvelope(
  proof: CccPrdProofV2,
  phase: CccPrdProofPhase,
  snapshot: GitSnapshot,
  result: CccSemanticProofSandboxedProcessResult,
  durationMs: number,
  code: CccCampaignProofExecutionRefusalCode,
  warnings: readonly string[] = Object.freeze([]),
): CccCampaignProofTerminalEnvelopeV2 {
  return Object.freeze({
    ...terminalEnvelopeBase(proof, phase, snapshot, result, durationMs),
    warnings,
    kind: "execution_refused",
    code,
  });
}

function semanticProofEnvelope(
  proof: CccPrdProofV2,
  phase: CccPrdProofPhase,
  snapshot: GitSnapshot,
  result: CccSemanticProofSandboxedProcessResult,
  durationMs: number,
): CccCampaignProofTerminalEnvelopeV2 {
  const refused = executionRefusalCode(result);
  if (refused) {
    return executionRefusedEnvelope(proof, phase, snapshot, result, durationMs, refused);
  }
  let evidence: CccCampaignProofEvidenceV2;
  try {
    evidence = parseSemanticProofEvidence(result.stdout, proof, phase, snapshot);
  } catch (error) {
    return executionRefusedEnvelope(
      proof,
      phase,
      snapshot,
      result,
      durationMs,
      "malformed_output",
      Object.freeze([semanticProofParseFailureWarning(error)]),
    );
  }
  if (evidence.passed && result.exitCode !== 0) {
    return executionRefusedEnvelope(
      proof,
      phase,
      snapshot,
      result,
      durationMs,
      "malformed_output",
      Object.freeze([`proof-evidence passed-with-nonzero-exit exitCode=${result.exitCode}`]),
    );
  }
  const evidenceSha256 = createHash("sha256")
    .update(canonicalCccPrdJson(evidence), "utf8")
    .digest("hex");
  return Object.freeze({
    ...terminalEnvelopeBase(proof, phase, snapshot, result, durationMs),
    kind: "verified",
    passed: evidence.passed,
    evidence,
    evidenceSha256,
  });
}

export const CCC_PRD_PROOF_VERIFIER_NONCONFORMING = "CCC_PRD_PROOF_VERIFIER_NONCONFORMING" as const;

/**
 * A proof's declared verifier ran but its stdout did not conform to the
 * ccc-prd.proof-evidence.v2 contract (or the verifier itself could not be
 * spawned/sealed at all). Distinct from CCC_CAMPAIGN_PROOF_CUSTODY_REFUSED,
 * which is a structural/closure-integrity refusal that never spawns a
 * process; this code always means "the verifier ran (or was attempted under
 * the real sealed toolchain) and its output was judged against the same
 * parser a live proof attempt uses".
 */
export class CccPrdProofVerifierNonconformingError extends Error {
  readonly code = CCC_PRD_PROOF_VERIFIER_NONCONFORMING;

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "CccPrdProofVerifierNonconformingError";
  }
}

// Shared with runSemanticProofV2's own identical-condition refusal below, so
// both the live per-attempt path and this preflight report one refusal
// identity for "this host lacks the semantic-proof-v2 sandbox backend".
export const CCC_CAMPAIGN_SEMANTIC_PROOF_SANDBOX_UNAVAILABLE =
  "CCC_CAMPAIGN_SEMANTIC_PROOF_SANDBOX_UNAVAILABLE" as const;

/**
 * The semantic-proof-v2 sandbox backend (sandbox-exec, Darwin-only today --
 * see docs/plans/2026-09-03-semantic-proof-sandbox-linux-gap.md) this host
 * would need to run a declared proof's verify command is not available.
 * Nothing about the verifier itself has been judged yet when this is thrown,
 * so it must never be confused with CccPrdProofVerifierNonconformingError:
 * that code means the verifier ran and failed the contract, this one means
 * the host cannot run it at all.
 */
export class CccCampaignSemanticProofSandboxUnavailableError extends Error {
  readonly code = CCC_CAMPAIGN_SEMANTIC_PROOF_SANDBOX_UNAVAILABLE;

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "CccCampaignSemanticProofSandboxUnavailableError";
  }
}

export type CccSemanticProofVerifierPreflightInput = Readonly<{
  repositoryRoot: string;
  baseCommit: string;
  proofs: readonly CccPrdProofV2[];
  modelWriteRoots: readonly string[];
  /** Test-only override of the per-run spawn bound; defaults to 300s. */
  timeoutMs?: number;
  signal?: AbortSignal;
}>;

export type CccSemanticProofVerifierPreflightDependencies = Readonly<{
  materialize: (
    input: CccSemanticProofMaterializationInput,
  ) => Promise<CccSemanticProofMaterialization>;
  verifyToolchain: (toolchain: CccPrdProofV2["executionToolchain"]) => Promise<void>;
  inspectSandboxReadiness: () => Promise<CccSemanticProofSandboxReadiness>;
  preflightSandbox: (input: CccSemanticProofSandboxPolicyInput) => void | Promise<void>;
  runSandbox: (
    input: RunCccSemanticProofSandboxedProcessInput,
  ) => Promise<CccSemanticProofSandboxedProcessResult>;
}>;

// Mirrors PROOF_COMMAND in packages/core/src/ccc-prd/semantic-proof-custody.ts
// and packages/engine/src/ccc-campaign-proof-materialization.ts. This is a
// defensive re-check, not a second security-relevant Taskfile parser: by the
// time this preflight runs (after assertCccPrdSemanticProofV2Custody), the
// core custody check has already parsed the real Taskfile.yml bytes and
// proven proof.command names exactly one admitted verify target.
const PREFLIGHT_PROOF_COMMAND = /^task (verify:[a-z0-9][a-z0-9:-]{0,63})$/u;

// Bounds a refusal message's stderr excerpt the same way the materialization
// module bounds its own executable-probe stderr excerpts: a fixed byte cap
// that never splits a multi-byte UTF-8 sequence.
const PREFLIGHT_STDERR_EXCERPT_BYTES = 4096;

// Shared by both the live per-attempt path (runSemanticProofV2) and this
// preflight: the deny-list a verifier is sandboxed against must be identical
// in both places, or a verifier that leans on host Python site-packages
// (denied live, but only if this list matches) could pass preflight and then
// fail -- or worse, silently read outside the sealed closure -- for real.
function semanticProofSandboxPolicyFor(
  materialized: CccSemanticProofMaterialization,
  proof: CccPrdProofV2,
  targetRoot: string,
  engineRoot: string,
): CccSemanticProofSandboxPolicyInput {
  return {
    proofRoot: materialized.proofRoot,
    scratchRoot: materialized.scratchRoot,
    taskExecutable: materialized.sealedExecutionToolchain.task.executablePath,
    nodeExecutable: materialized.sealedExecutionToolchain.node.executablePath,
    ...(materialized.sealedExecutionToolchain.python ? {
      pythonExecutable: materialized.sealedExecutionToolchain.python.executablePath,
      pythonHome: sealedPythonHome(materialized.sealedExecutionToolchain.python),
      pythonPathRoots: [
        ...materialized.sealedExecutionToolchain.python.runtimeManifest.sitePackagesRoots,
        ...materialized.sealedExecutionToolchain.python.runtimeManifest.extensionModuleRoots,
      ],
      pythonRuntimeFiles: [
        materialized.sealedExecutionToolchain.python.runtimeManifest.interpreter.path,
        ...materialized.sealedExecutionToolchain.python.runtimeManifest.dylibClosure.map(({ path }) => path),
        ...materialized.sealedExecutionToolchain.python.runtimeManifest.runtimeSupport.map(({ path }) => path),
      ],
      pythonRuntimeExecutables:
        materialized.sealedExecutionToolchain.python.runtimeManifest.runtimeSupport.map(({ path }) => path),
    } : {}),
    deniedReadRoots: Object.freeze([
      ...new Set([
        targetRoot,
        engineRoot,
        ...(proof.executionToolchain.python ? [
          proof.executionToolchain.python.runtimeManifest.stdlibRoot,
          proof.executionToolchain.python.runtimeManifest.pythonHomeRoot,
          ...proof.executionToolchain.python.runtimeManifest.sitePackagesRoots,
          ...proof.executionToolchain.python.runtimeManifest.extensionModuleRoots,
          ...proof.executionToolchain.python.runtimeManifest.dylibClosure.map(({ path }) => dirname(path)),
          ...proof.executionToolchain.python.runtimeManifest.runtimeSupport.map(({ path }) => dirname(path)),
          dirname(proof.executionToolchain.python.executablePath),
        ].filter((path) => ![
          "/usr/lib",
          "/usr/share",
          "/System/Library",
        ].some((systemRoot) => path === systemRoot || path.startsWith(`${systemRoot}/`))) : []),
      ]),
    ]),
  };
}

/**
 * Runs each declared proof's verify command against the pinned base commit,
 * in the same sealed materialize-then-sandbox path a real attempt uses
 * (admitAndMaterializeCccSemanticProof + verifyCccSemanticProofToolchainBeforeSpawn
 * + the semantic-proof sandbox), and judges the result with the exact same
 * semanticProofEnvelope/parseSemanticProofEvidence a live proof attempt uses --
 * never a second parser. No candidate implementation exists yet at this
 * point, so materialization is asked to tolerate an absent (not merely
 * unreadable) candidate blob; a conforming verifier must still emit valid
 * ccc-prd.proof-evidence.v2 JSON in that state (very likely reporting failing
 * results), so this genuinely proves the harness's *output shape* is correct
 * independent of whether the feature under test exists yet.
 *
 * This intentionally reuses the sandbox and toolchain-sealing primitives
 * rather than the full per-attempt orchestration in runSemanticProofV2:
 * that path is coupled to a live campaign's workflow-node execution context,
 * work-item lease fence, and durable proof-attempt reservation/settlement,
 * none of which exist yet at preview/import time, and reproducing that
 * coupling here would risk drifting the two paths apart. The sealing and
 * evidence-parsing guarantees that actually matter for this check --
 * verifier-closure digest pinning, single admitted Taskfile target, sandbox
 * confinement, and the evidence-evidence contract itself -- are fully reused,
 * not re-implemented.
 */
export async function assertCccSemanticProofVerifierConformance(
  input: CccSemanticProofVerifierPreflightInput,
  dependencies: Partial<CccSemanticProofVerifierPreflightDependencies> = {},
): Promise<void> {
  input.signal?.throwIfAborted();
  if (input.proofs.length === 0) return;
  const materialize = dependencies.materialize ?? admitAndMaterializeCccSemanticProof;
  const verifyToolchain = dependencies.verifyToolchain ?? verifyCccSemanticProofToolchainBeforeSpawn;
  const inspectSandboxReadiness = dependencies.inspectSandboxReadiness
    ?? inspectCccSemanticProofSandboxReadiness;
  const preflightSandbox = dependencies.preflightSandbox ?? assertCccSemanticProofSandboxReady;
  const runSandbox = dependencies.runSandbox ?? runCccSemanticProofSandboxedProcess;

  const sandboxReadiness = await inspectSandboxReadiness();
  input.signal?.throwIfAborted();
  if (!isCccSemanticProofSandboxReady(sandboxReadiness)) {
    throw new CccCampaignSemanticProofSandboxUnavailableError(
      `CCC semantic-proof verifier preflight sandbox is unavailable (${sandboxReadiness.code}): ${sandboxReadiness.message}`,
    );
  }
  const repositoryRoot = await realpath(input.repositoryRoot);
  const sourceTree = await gitObject(repositoryRoot, input.baseCommit, "tree");
  const engineRoot = await realpath(
    fileURLToPath(new URL("../../..", import.meta.url)),
  );
  const snapshot: GitSnapshot = {
    targetRoot: repositoryRoot,
    worktreeRoot: repositoryRoot,
    sourceCommit: input.baseCommit,
    sourceTree,
    mutationPaths: [],
  };

  for (const proof of input.proofs) {
    input.signal?.throwIfAborted();
    if (proof.phases.length === 0) {
      throw new CccPrdProofVerifierNonconformingError(
        `CCC semantic-proof verifier preflight found no admitted phase for ${proof.id}`,
      );
    }
    if (!PREFLIGHT_PROOF_COMMAND.test(proof.command)) {
      throw new CccPrdProofVerifierNonconformingError(
        `CCC semantic-proof verifier preflight refused a non-canonical command for ${proof.id}`,
      );
    }
    const tempRoot = await mkdtemp(join(tmpdir(), "ccc-semantic-proof-preflight-"));
    try {
      // Materialize and seal the toolchain exactly once per proof, not once
      // per phase: a proof's closure, candidates, and executionToolchain do
      // not vary by phase (only the CCC_PROOF_PHASE env var the harness
      // reads at runtime does), so re-sealing per phase would be redundant
      // work, not additional safety -- and the live per-attempt path also
      // seals exactly once per attempt. The per-phase 300s runSandbox bound
      // below is unaffected.
      let materialized: CccSemanticProofMaterialization;
      try {
        materialized = await materialize({
          repositoryRoot,
          baseCommit: input.baseCommit,
          sourceCommit: input.baseCommit,
          proof,
          modelWriteRoots: input.modelWriteRoots,
          outputRoot: tempRoot,
          allowMissingCandidates: true,
        });
        await verifyToolchain(materialized.sealedExecutionToolchain);
      } catch (error) {
        input.signal?.throwIfAborted();
        throw new CccPrdProofVerifierNonconformingError(
          `CCC semantic-proof verifier preflight for ${proof.id} could not seal the verifier: ${
            error instanceof Error ? error.message : String(error)
          }`,
          { cause: error },
        );
      }
      for (const phase of proof.phases) {
        input.signal?.throwIfAborted();
        const policy = semanticProofSandboxPolicyFor(materialized, proof, repositoryRoot, engineRoot);
        try {
          await preflightSandbox(policy);
        } catch (error) {
          input.signal?.throwIfAborted();
          throw new CccPrdProofVerifierNonconformingError(
            `CCC semantic-proof verifier preflight for ${proof.id} sandbox refused: ${
              error instanceof Error ? error.message : String(error)
            }`,
            { cause: error },
          );
        }
        const startedAt = Date.now();
        let result: CccSemanticProofSandboxedProcessResult;
        try {
          const loopbackPort = proofRequiresNodeLoopback(proof)
            ? await acquireCccSemanticProofLoopbackPort()
            : undefined;
          result = await runSandbox({
            ...policy,
            ...(loopbackPort !== undefined ? { loopbackPort } : {}),
            executable: materialized.sealedExecutionToolchain.task.executablePath,
            args: materialized.taskArgv,
            proofEnvironment: {
              CCC_PROOF_ID: proof.id,
              CCC_PROOF_PHASE: phase,
              CCC_PROOF_SOURCE_COMMIT: input.baseCommit,
              CCC_PROOF_SOURCE_TREE: sourceTree,
            },
            timeoutMs: input.timeoutMs ?? 300_000,
            maxOutputBytes: MAX_SEMANTIC_PROOF_OUTPUT_BYTES,
            signal: input.signal,
          });
        } catch (error) {
          input.signal?.throwIfAborted();
          throw new CccPrdProofVerifierNonconformingError(
            `CCC semantic-proof verifier preflight for ${proof.id} could not launch: ${
              error instanceof Error ? error.message : String(error)
            }`,
            { cause: error },
          );
        }
        input.signal?.throwIfAborted();
        const envelope = semanticProofEnvelope(
          proof,
          phase,
          snapshot,
          result,
          Math.max(0, Date.now() - startedAt),
        );
        if (envelope.kind === "execution_refused") {
          const firstStdoutLine = (result.stdout.split("\n")[0] ?? "").slice(0, 500);
          const { excerpt: stderrExcerpt, truncated: stderrTruncated } = boundedUtf8Excerpt(
            Buffer.from(result.stderr, "utf8"),
            PREFLIGHT_STDERR_EXCERPT_BYTES,
          );
          throw new CccPrdProofVerifierNonconformingError(
            `CCC semantic-proof verifier for ${proof.id} (phase ${phase}) is nonconforming: `
              + `${envelope.code}${
                envelope.warnings.length > 0 ? ` (${envelope.warnings.join("; ")})` : ""
              }; first stdout line: ${JSON.stringify(firstStdoutLine)}`
              + `; stderr: ${JSON.stringify(`${stderrExcerpt}${stderrTruncated ? "...[truncated]" : ""}`)}`,
          );
        }
      }
    } finally {
      await makeTempTreeWriteable(tempRoot);
      await rm(tempRoot, { recursive: true, force: true });
    }
  }
}

function sandboxRefusedResult(): CccSemanticProofSandboxedProcessResult {
  const emptySha256 = createHash("sha256").update("", "utf8").digest("hex");
  return {
    exitCode: null,
    signal: null,
    stdout: "",
    stderr: "",
    stdoutSha256: emptySha256,
    stderrSha256: emptySha256,
    timedOut: false,
    killed: false,
    outputOverLimit: false,
  };
}

function assertPathWithinTempRoot(path: string, tempRoot: string): void {
  const fromRoot = relative(tempRoot, path);
  if (fromRoot.startsWith(`..${sep}`) || fromRoot === ".." || isAbsolute(fromRoot)) {
    throw new Error("CCC semantic-proof cleanup path escaped its temp root");
  }
}

async function makeTempTreeWriteable(root: string, tempRoot = root): Promise<void> {
  assertPathWithinTempRoot(root, tempRoot);
  const rootStat = await lstat(root).catch(() => undefined);
  if (!rootStat) return;
  if (rootStat.isSymbolicLink()) {
    await unlink(root).catch(() => undefined);
    return;
  }
  if (!rootStat.isDirectory()) {
    await chmod(root, 0o600).catch(() => undefined);
    return;
  }
  await chmod(root, 0o700).catch(() => undefined);
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  await Promise.all(entries.map(async (entry) => {
    const child = join(root, entry.name);
    if (entry.isSymbolicLink()) await unlink(child).catch(() => undefined);
    else await makeTempTreeWriteable(child, tempRoot);
  }));
}

type SemanticProofRuntimeDependencies = Readonly<{
  proofAttempts: CccCampaignSemanticProofAttemptApi;
  materialize: (
    input: CccSemanticProofMaterializationInput,
  ) => Promise<CccSemanticProofMaterialization>;
  verifyToolchain: (toolchain: CccPrdProofV2["executionToolchain"]) => Promise<void>;
  inspectSandboxReadiness: () => Promise<CccSemanticProofSandboxReadiness>;
  preflightSandbox: (input: CccSemanticProofSandboxPolicyInput) => void | Promise<void>;
  runSandbox: (
    input: RunCccSemanticProofSandboxedProcessInput,
  ) => Promise<CccSemanticProofSandboxedProcessResult>;
}>;

// macOS can refuse freshly sealed Node copies when several proof nodes seal and
// probe them at once. This host-wide custody step is intentionally fixed at one;
// provider and verifier execution concurrency remain governed separately.
const semanticProofPreparationSemaphore = new AgentSemaphore(1);

async function withSerializedSemanticProofPreparation<T>(
  prepare: () => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  await semanticProofPreparationSemaphore.acquire(PRIORITY_EXECUTE, signal);
  try {
    signal?.throwIfAborted();
    return await prepare();
  } finally {
    semanticProofPreparationSemaphore.release();
  }
}

async function runSemanticProofV2(
  input: CreateCccCampaignProofSuiteHandlerInput,
  dependencies: SemanticProofRuntimeDependencies,
  node: Parameters<WorkflowNodeHandler>[0],
  context: WorkflowNodeExecutionContext,
): Promise<WorkflowNodeResult> {
  context.signal?.throwIfAborted();
  const sandboxReadiness = await dependencies.inspectSandboxReadiness();
  if (!isCccSemanticProofSandboxReady(sandboxReadiness)) {
    proofRefusal(
      `CCC campaign semantic proof sandbox is unavailable (${sandboxReadiness.code}): ${sandboxReadiness.message}`,
      CCC_CAMPAIGN_SEMANTIC_PROOF_SANDBOX_UNAVAILABLE,
    );
  }
  const layer = input.store.getAsyncLayer();
  if (!layer) {
    proofRefusal("CCC campaign semantic proof execution requires PostgreSQL custody");
  }
  const fence = workItemFence(context);
  const originTaskId = context.execution?.originTaskId;
  if (typeof originTaskId !== "string" || originTaskId.length === 0) {
    proofRefusal(
      "CCC campaign semantic proof origin task identity is missing",
      "CCC_CAMPAIGN_PROOF_FENCE_REFUSED",
    );
  }
  await assertLiveWorkItemFence(input.store, originTaskId, fence);
  const execution = await resolveSemanticProofExecution(input, node, context);
  const engineRoot = await realpath(
    input.engineRootDir ?? fileURLToPath(new URL("../../..", import.meta.url)),
  );
  const catalog = v2ProofCatalog(execution.campaign);

  for (const proofId of execution.proofIds) {
    context.signal?.throwIfAborted();
    const proof = catalog.find(({ id }) => id === proofId);
    if (!proof || !proof.phases.includes(execution.phase)) {
      proofRefusal(
        `CCC campaign semantic proof ${proofId} does not admit phase ${execution.phase}`,
        "CCC_CAMPAIGN_PROOF_CUSTODY_REFUSED",
      );
    }
    assertSemanticProofCandidateOwnership(proof, execution.candidateOwnershipRoots);
    let digests: ReturnType<typeof computeCccPrdProofV2AdmissionDigests>;
    try {
      digests = semanticProofDigests(proof);
    } catch (error) {
      if (error instanceof PermanentError) throw error;
      proofRefusal(
        `CCC campaign semantic proof ${proof.id} admission custody is malformed: ${
          error instanceof Error ? error.message : String(error)
        }`,
        "CCC_CAMPAIGN_PROOF_CUSTODY_REFUSED",
      );
    }

    const tempRoot = await mkdtemp(join(tmpdir(), "ccc-semantic-proof-execution-"));
    try {
      let materialized: CccSemanticProofMaterialization;
      try {
        materialized = await withSerializedSemanticProofPreparation(async () => {
          const prepared = await dependencies.materialize({
            repositoryRoot: execution.snapshot.targetRoot,
            baseCommit: execution.campaign.targetRepository.baseCommit,
            sourceCommit: execution.snapshot.sourceCommit,
            proof,
            modelWriteRoots: execution.verifierDisjointRoots,
            outputRoot: tempRoot,
          });
          if (
            prepared.closureSha256 !== digests.verifierClosureSha256
            || prepared.candidateInputsSha256 !== digests.candidateInputsSha256
          ) {
            throw new Error("materialized proof digests differ from immutable admission");
          }
          await dependencies.verifyToolchain(prepared.sealedExecutionToolchain);
          await dependencies.preflightSandbox(
            semanticProofSandboxPolicyFor(prepared, proof, execution.snapshot.targetRoot, engineRoot),
          );
          return prepared;
        }, context.signal);
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") throw error;
        proofRefusal(
          `CCC campaign semantic proof ${proof.id} pre-dispatch custody refused: ${
            error instanceof Error ? error.message : String(error)
          }`,
          "CCC_CAMPAIGN_PROOF_CUSTODY_REFUSED",
        );
      }

      await assertLiveWorkItemFence(input.store, originTaskId, fence);
      const reserved = await withSemanticProofDeadlineTranslation(() => (
        dependencies.proofAttempts.reserve({
        layer,
        rootDir: input.rootDir,
        taskId: execution.nativeTaskId,
        proofId: proof.id,
        attemptContractVersion: "v2",
        phase: execution.phase,
        sourceCommit: execution.snapshot.sourceCommit,
        sourceTree: execution.snapshot.sourceTree,
        workItemFence: {
          workItemId: fence.workItemId,
          runId: fence.runId,
          attempt: fence.attempt,
        },
        verifierClosureSha256: digests.verifierClosureSha256,
        candidateInputsSha256: digests.candidateInputsSha256,
        executionToolchainSha256: digests.executionToolchainSha256,
        })
      ));
      const terminalReplay = terminalAttemptResult(reserved, proof.id);
      if (terminalReplay) return terminalReplay;
      if (reserved.state === "committed") continue;

      await assertLiveWorkItemFence(input.store, originTaskId, fence);
      const timeoutMs = verificationTimeoutMs(execution.campaign, context);
      const dispatch = await withSemanticProofDeadlineTranslation(() => (
        dependencies.proofAttempts.begin({
          layer,
          attemptKey: reserved.attemptKey,
          controllerToken: reserved.controllerToken,
        })
      ));
      if (dispatch.kind !== "dispatch-permit") {
        const terminal = terminalAttemptResult(dispatch.attempt, proof.id);
        if (terminal) return terminal;
        if (dispatch.attempt.state === "committed") continue;
        proofRefusal(
          `CCC campaign semantic proof ${proof.id} dispatch was not permitted`,
          "CCC_CAMPAIGN_PROOF_DISPATCH_REFUSED",
        );
      }

      const startedAt = Date.now();
      let terminalEnvelope: CccCampaignProofTerminalEnvelopeV2;
      let processResult: CccSemanticProofSandboxedProcessResult | undefined;
      try {
        const loopbackPort = proofRequiresNodeLoopback(proof)
          ? await acquireCccSemanticProofLoopbackPort()
          : undefined;
        processResult = await dependencies.runSandbox({
          ...semanticProofSandboxPolicyFor(materialized, proof, execution.snapshot.targetRoot, engineRoot),
          ...(loopbackPort !== undefined ? { loopbackPort } : {}),
          executable: materialized.sealedExecutionToolchain.task.executablePath,
          args: materialized.taskArgv,
          proofEnvironment: {
            CCC_PROOF_ID: proof.id,
            CCC_PROOF_PHASE: execution.phase,
            CCC_PROOF_SOURCE_COMMIT: execution.snapshot.sourceCommit,
            CCC_PROOF_SOURCE_TREE: execution.snapshot.sourceTree,
          },
          timeoutMs,
          maxOutputBytes: MAX_SEMANTIC_PROOF_OUTPUT_BYTES,
          signal: context.signal,
        });
        terminalEnvelope = semanticProofEnvelope(
          proof,
          execution.phase,
          execution.snapshot,
          processResult,
          Math.max(0, Date.now() - startedAt),
        );
      } catch (error) {
        terminalEnvelope = executionRefusedEnvelope(
          proof,
          execution.phase,
          execution.snapshot,
          sandboxRefusedResult(),
          Math.max(0, Date.now() - startedAt),
          "sandbox_refused",
          Object.freeze(context.signal?.aborted ? ["proof cancelled after native closure; passing evidence refused"] : [
            `sandbox launch refused: ${error instanceof Error ? error.message : String(error)}`,
          ]),
        );
      }

      // FNXC:CccSemanticProofCancellation 2026-10-16-11:40: Flush known native closure as nonpassing under the exact live lease before surfacing cancellation; unknown ownership cannot settle.
      await assertLiveWorkItemFence(input.store, originTaskId, fence);
      if (context.signal?.aborted && processResult) terminalEnvelope = executionRefusedEnvelope(
        proof, execution.phase, execution.snapshot, processResult, Math.max(0, Date.now() - startedAt),
        executionRefusalCode(processResult) ?? "sandbox_refused", Object.freeze(["proof cancelled after native closure; passing evidence refused"]),
      );
      const settled = await dependencies.proofAttempts.settle({
        layer,
        attemptKey: reserved.attemptKey,
        controllerToken: reserved.controllerToken,
        terminalEnvelope,
        workflowFence: { ...fence, originTaskId },
        signal: context.signal,
      });
      context.signal?.throwIfAborted();
      const terminal = terminalAttemptResult(settled, proof.id);
      if (terminal) return terminal;
      if (settled.state !== "committed") {
        proofRefusal(
          `CCC campaign semantic proof ${proof.id} terminal state is invalid`,
          "CCC_CAMPAIGN_PROOF_SETTLEMENT_REFUSED",
        );
      }
    } finally {
      await makeTempTreeWriteable(tempRoot);
      await rm(tempRoot, { recursive: true, force: true });
    }
  }

  return {
    outcome: "success",
    value: "ccc-proof-suite-passed",
    contextPatch: {
      "ccc:proof:source-commit": execution.snapshot.sourceCommit,
      "ccc:proof:source-tree": execution.snapshot.sourceTree,
      "ccc:proof:mutation-paths": execution.snapshot.mutationPaths,
      "ccc:proof:ids": execution.proofIds,
      "ccc:proof:phase": execution.phase,
    },
  };
}

export function createCccCampaignProofSuiteHandler(
  input: CreateCccCampaignProofSuiteHandlerInput,
): WorkflowNodeHandler {
  const proofAttempts = input.proofAttempts ?? defaultProofAttempts();
  const semanticProofDependencies: SemanticProofRuntimeDependencies = {
    proofAttempts: input.semanticProofAttempts ?? defaultSemanticProofAttempts(),
    materialize: input.materializeSemanticProof ?? admitAndMaterializeCccSemanticProof,
    verifyToolchain: input.verifySemanticProofToolchain
      ?? verifyCccSemanticProofToolchainBeforeSpawn,
    inspectSandboxReadiness: input.inspectSemanticProofSandboxReadiness
      ?? inspectCccSemanticProofSandboxReadiness,
    preflightSandbox: input.preflightSemanticProofSandbox
      ?? assertCccSemanticProofSandboxReady,
    runSandbox: input.runSemanticProofSandbox ?? runCccSemanticProofSandboxedProcess,
  };
  const runVerification = input.runVerification ?? runVerificationCommand;
  const inspectConfinementReadiness = input.inspectVerifierConfinementReadiness
    ?? inspectVerifierConfinementReadiness;

  const handler: WorkflowNodeHandler = async (node, context): Promise<WorkflowNodeResult> => {
    if (node.config?.cccProofGate === true || node.config?.cccProofPhase !== undefined) {
      return runSemanticProofV2(input, semanticProofDependencies, node, context);
    }
    if (node.config?.cccProofSuite !== true) {
      proofRefusal("CCC campaign proof-suite handler received a non-proof node");
    }
    context.signal?.throwIfAborted();
    const proofIds = requiredStrings(node.config.cccProofIds, "proof ids");
    const semanticTaskIds = requiredStrings(node.config.cccPrdTaskIds, "semantic task ids");
    const nativeTaskIds = node.config.cccNativeTaskIds === undefined
      ? semanticTaskIds
      : requiredStrings(node.config.cccNativeTaskIds, "native task ids");
    const finalSemanticTaskId = node.config.cccPrdTaskId;
    const finalNativeTaskId = node.config.cccNativeTaskId ?? finalSemanticTaskId;
    if (
      nativeTaskIds.length !== semanticTaskIds.length
      || typeof finalSemanticTaskId !== "string"
      || finalSemanticTaskId.length === 0
      || finalSemanticTaskId !== finalSemanticTaskId.trim()
      || typeof finalNativeTaskId !== "string"
      || finalNativeTaskId.length === 0
      || finalNativeTaskId !== finalNativeTaskId.trim()
      || semanticTaskIds.indexOf(finalSemanticTaskId) < 0
      || nativeTaskIds[semanticTaskIds.indexOf(finalSemanticTaskId)] !== finalNativeTaskId
      || context.execution?.semanticTaskId !== finalSemanticTaskId
      || context.execution?.nativeTaskId !== finalNativeTaskId
    ) {
      proofRefusal("CCC campaign proof integration task identity is missing or does not match sealed execution");
    }
    const layer = input.store.getAsyncLayer();
    if (!layer) {
      proofRefusal("CCC campaign proof execution requires PostgreSQL custody");
    }
    const fence = workItemFence(context);
    const originTaskId = context.execution?.originTaskId;
    if (typeof originTaskId !== "string" || originTaskId.length === 0) {
      proofRefusal(
        "CCC campaign proof origin task identity is missing",
        "CCC_CAMPAIGN_PROOF_FENCE_REFUSED",
      );
    }
    await assertLiveWorkItemFence(input.store, originTaskId, fence);
    const tasks = await Promise.all(nativeTaskIds.map((taskId) => input.store.getTask(taskId)));
    const contexts = await Promise.all(nativeTaskIds.map((taskId) =>
      input.store.getCccCampaignContextForTask(taskId)));
    if (contexts.some((campaign) => campaign == null)) {
      proofRefusal("CCC campaign proof task custody is missing");
    }
    const campaigns = contexts as CccCampaignTaskContext[];
    const mappingDrift = campaigns.some((candidate, index) => (
      candidate.taskId !== nativeTaskIds[index]
      || candidate.semanticTaskId !== semanticTaskIds[index]
      || candidate.route.taskId !== semanticTaskIds[index]
    ));
    const campaign = campaigns.find(({ taskId }) => taskId === finalNativeTaskId);
    if (
      mappingDrift
      || !campaign
      || campaigns.some((candidate) => !sameCampaign(campaign, candidate))
    ) {
      proofRefusal("CCC campaign proof tasks do not share one exact imported campaign");
    }
    const declaredProofIds = campaign.proofs.map(({ id }) => id);
    if (!sameSorted(proofIds, declaredProofIds)) {
      proofRefusal("CCC campaign proof node must execute every declared proof exactly once");
    }
    const finalTask = tasks.find(({ id }) => id === finalNativeTaskId);
    if (!finalTask) {
      proofRefusal("CCC campaign proof integration task is missing");
    }
    const gitSnapshot = await inspectFinalGit(
      input.rootDir,
      finalTask,
      campaign,
      tasks,
      campaigns,
    );
    const timeoutMs = verificationTimeoutMs(campaign, context);
    const confinementReadiness = await inspectConfinementReadiness();
    if (!isVerifierConfinementReady(confinementReadiness)) {
      proofRefusal(
        `CCC campaign verifier confinement is unavailable (${confinementReadiness.code}): ${confinementReadiness.message}`,
        "CCC_CAMPAIGN_VERIFIER_CONFINEMENT_UNAVAILABLE",
      );
    }

    for (const proofId of proofIds) {
      context.signal?.throwIfAborted();
      const proof = campaign.proofs.find(({ id }) => id === proofId);
      if (!proof) {
        proofRefusal(`CCC campaign proof ${proofId} definition is missing`);
      }
      const reserved = await proofAttempts.reserve({
        layer,
        rootDir: input.rootDir,
        taskId: finalNativeTaskId,
        proofId,
        scope: "campaign",
        sourceCommit: gitSnapshot.sourceCommit,
        sourceTree: gitSnapshot.sourceTree,
        workItemFence: fence,
      });
      const terminalReplay = terminalAttemptResult(reserved, proofId);
      if (terminalReplay) return terminalReplay;
      if (reserved.state === "committed") continue;

      await assertLiveWorkItemFence(input.store, originTaskId, fence);
      const dispatch = await proofAttempts.begin({
        layer,
        attemptKey: reserved.attemptKey,
        controllerToken: reserved.controllerToken,
      });
      if (dispatch.kind !== "dispatch-permit") {
        const terminal = terminalAttemptResult(dispatch.attempt, proofId);
        if (terminal) return terminal;
        if (dispatch.attempt.state === "committed") continue;
        proofRefusal(
          `CCC campaign proof ${proofId} dispatch was not permitted`,
          "CCC_CAMPAIGN_PROOF_DISPATCH_REFUSED",
        );
      }

      const result = await runVerification({
        command: proof.command,
        cwd: gitSnapshot.worktreeRoot,
        timeoutMs,
        onHeartbeat: () => undefined,
        signal: context.signal,
      });
      const preservedGitSnapshot = await verifierPreservedGitSnapshot(gitSnapshot);
      const settledResult = preservedGitSnapshot
        ? result
        : {
          ...result,
          success: false,
          warnings: [
            ...result.warnings,
            "CCC_CAMPAIGN_PROOF_VERIFIER_MUTATION: verifier changed the inspected commit, tree, or worktree",
          ],
        };
      await assertLiveWorkItemFence(input.store, originTaskId, fence);
      const settled = await proofAttempts.settle({
        layer,
        attemptKey: reserved.attemptKey,
        controllerToken: reserved.controllerToken,
        result: {
          ...settledResult,
          changedPathsSha256: sha256CanonicalStrings(gitSnapshot.mutationPaths),
        },
      });
      const terminal = terminalAttemptResult(settled, proofId);
      if (terminal) return terminal;
      if (settled.state !== "committed") {
        proofRefusal(
          `CCC campaign proof ${proofId} terminal state is invalid`,
          "CCC_CAMPAIGN_PROOF_SETTLEMENT_REFUSED",
        );
      }
    }

    return {
      outcome: "success",
      value: "ccc-proof-suite-passed",
      contextPatch: {
        "ccc:proof:source-commit": gitSnapshot.sourceCommit,
        "ccc:proof:source-tree": gitSnapshot.sourceTree,
        "ccc:proof:mutation-paths": gitSnapshot.mutationPaths,
        "ccc:proof:ids": proofIds,
      },
    };
  };
  return input.reviewPort ? input.reviewPort(handler) : handler;
}
