import { CCC_PLANNING_BUDGET_POLICY_V1, CCC_PRD_IMPORT_MAX_DURATION_MS, CCC_PRD_IMPORT_MAX_REQUESTS,
  CccPlanningRefusal, admitCccRequestToCodeRoutes, assessCccBuildFit, canonicalCccPrdJson, cccPlanningImportKey,
  classifyCccModelIdentity, computeCccPlanningClosureDigest, createCccPrdProductExecutionPlan, drizzleSql as sql, importCccPrdBundle,
  inspectCccPlanningImportLink, inspectCccPrdImport, linkCccPlanningImport, recordCccPlanningImportIntent,
  reconcileCccPrdImport, type AsyncDataLayer, type CccPlanningArtifactRef, type CccPlanningImportClosure,
  type CccPlanningImportIntentV1, type CccPlanningLiveAuthorityReceiptV1, type CccPlanningReviewIdentity,
  type CccPlanningRoutingPlanV1, type CccPlanningTaskPlanV1, type CccPrdProductExecutionPlan, type CccPrdSemanticBundle,
  type CccPrdSemanticProofToolchainPaths, type CccQualifiedPin, type TaskStore } from "@fusion/core";
import { preflightCccPrdProductPacket, preflightCccPrdProductTarget, type CccPrdProductImportPreflightDependencies,
  type CccPrdProductPacketPreflight } from "../ccc-prd/product-import-preflight.js";
import { inspectVerifierConfinementReadiness, isVerifierConfinementReady } from "../run-verification-tool.js";
import { inspectCccSemanticProofSandboxReadiness } from "../ccc-campaign-proof-sandbox.js";
import { ensureCccPlanningBuildBaseline } from "./build-baseline.js";
import { releaseCccPlanningLiveExecution } from "./live-execution-release.js";
import type { CccPlanningCompiledPacket } from "./native-compilation.js";
import type { CccPlanningAdmissionFacts } from "./packet.js";
import type { CccPlanningStageContext } from "./ports.js";
import { simulateCccPlanningSchedule } from "./schedule-simulation.js";
import { readCccPlanningSpecReady } from "./spec-ready.js";
import { cccPlanningArtifactRef, cccPlanningSha256, listCccPlanningStageArtifacts, parseCccPlanningArtifactJson,
  publishCccPlanningControllerArtifact, readCccPlanningStageArtifact, requireCccPlanningArtifact,
} from "./stages/shared.js";
import { currentCccPlanningArtifact } from "./stages/spec.js";

export type CccPlanningImportBridgeInput = Readonly<{ layer: AsyncDataLayer; store: TaskStore; ctx: CccPlanningStageContext;
  specReady: CccPlanningArtifactRef; facts: CccPlanningAdmissionFacts; pins: readonly CccQualifiedPin[];
  receipt: CccPlanningLiveAuthorityReceiptV1; receiptSha256: string }>;
export type CccPlanningImportBridgeDependencies = Readonly<{
  compile(facts: CccPlanningAdmissionFacts): Promise<CccPlanningCompiledPacket>;
  toolchainPaths: CccPrdSemanticProofToolchainPaths;
  preflight: CccPrdProductImportPreflightDependencies;
  ensureBaseline?: typeof ensureCccPlanningBuildBaseline;
  importCccPrdBundle?: typeof importCccPrdBundle;
  inspectCccPrdImport?: typeof inspectCccPrdImport;
  reconcileCccPrdImport?: typeof reconcileCccPrdImport;
  release?: typeof releaseCccPlanningLiveExecution;
  observeBaseline?: Parameters<typeof releaseCccPlanningLiveExecution>[0]["observeBaseline"];
  hooks?: Readonly<{ afterPublish?: () => Promise<void>; afterIntent?: () => Promise<void> }>;
}>;
export type CccPlanningImportBridgeResult =
  | Readonly<{ kind: "imported"; importKey: string; importId: string; bundleHash: string; receiptKey: string; replayed: boolean; release: "released" | "awaiting_operator" }>
  | Readonly<{ kind: "refused"; code: string; message: string; intentPublished: false }>
  | Readonly<{ kind: "parked"; code: string; message: string }>
  | Readonly<{ kind: "budget_exhausted"; code: "CCC_PLANNING_BUILD_FIT_INSUFFICIENT" }>;
type Limits = CccPlanningImportIntentV1["limits"];
type FactsArtifact = CccPlanningAdmissionFacts & Readonly<{ bounds: Limits }>;
const refuse = (code: string, message: string): CccPlanningImportBridgeResult => ({ kind: "refused", code, message, intentPublished: false });
const exact = (a: unknown, b: unknown): boolean => canonicalCccPrdJson(a) === canonicalCccPrdJson(b);
const bundleBounds = (limits: Limits) => ({ maxRequests: limits.maxRequests, maxDurationMs: limits.maxDurationMs, maxConcurrency: limits.maxConcurrency });

function executionPlan(bundle: CccPrdSemanticBundle, routing: CccPlanningRoutingPlanV1): CccPrdProductExecutionPlan {
  if (routing.routes.some((route) => !classifyCccModelIdentity(route.modelId).admitted || route.modelId !== "glm/glm-5.3-flash"))
    throw new CccPlanningRefusal("CCC_PLANNING_ROUTE_NOT_ADMITTED", "writer route is not the exact admitted writer pin");
  if (bundle.schema !== "ccc-prd.bundle.v2" || bundle.documents.some((d) => d.id.startsWith("cccplan-"))
    || bundle.tasks.some((task) => !task.proofIds.some((id) => bundle.proofs.some((p) => p.id === id && p.phases.includes("task")))))
    throw new CccPlanningRefusal("CCC_PLANNING_GRAPH_INADMISSIBLE", "every provider task requires a semantic v2 task-phase proof gate");
  const selections = Object.fromEntries(routing.routes.map((route) => [route.taskId, { providerId: route.providerId,
    modelId: route.modelId, transport: route.transport, receiptAdapterId: "terminal-route-sse-comments.v1" as const }]));
  if (Object.keys(selections).length !== routing.routes.length) throw new CccPlanningRefusal("CCC_PLANNING_GRAPH_INADMISSIBLE", "duplicate task route");
  const plan = createCccPrdProductExecutionPlan({ bundle, routesByTaskId: selections });
  if (plan.policy.schema !== "ccc-campaign.execution-policy.v2") throw new CccPlanningRefusal("CCC_PLANNING_GRAPH_INADMISSIBLE", "planning requires product execution policy v2");
  return plan;
}

/** G8 is constructed only for judge:final. K2's role callback cannot enforce that identity on its own. */
function admitRoutes(plan: CccPrdProductExecutionPlan, pins: readonly CccQualifiedPin[]): string | null {
  const reviewer = pins.find((pin) => pin.modelId === "minimax/MiniMax-M3");
  const reviews: CccPlanningReviewIdentity[] = plan.policy.routes.map((route) => ({ taskId: `review:${route.taskId}`, routeKind: "g7-review",
    reviewOfTaskId: route.taskId, providerId: reviewer?.providerId ?? "", modelId: "minimax/MiniMax-M3", transport: "pi", receiptAdapterId: "terminal-route-sse-comments.v1" }));
  reviews.push({ taskId: "judge:final", routeKind: "g8-judge", reviewOfTaskId: null, providerId: reviewer?.providerId ?? "",
    modelId: "minimax/MiniMax-M3", transport: "pi", receiptAdapterId: "terminal-route-sse-comments.v1" });
  const writers = new Set(plan.policy.routes.map((route) => route.taskId));
  const results = admitCccRequestToCodeRoutes({ routes: [...plan.policy.routes, ...reviews], pins,
    roleOf: (id) => writers.has(id) ? "writer" : "g7-review", reviewedTaskOf: (id) => id.slice("review:".length) });
  return results.length ? canonicalCccPrdJson(results) : null;
}

async function readClock(i: CccPlanningImportBridgeInput) {
  const rows = await i.layer.db.execute(sql`SELECT clock_timestamp()::text AS now, deadline_at, authority_receipt_sha256,
    target_repository, admitted_base, revision, state, mode FROM project.ccc_planning_runs
    WHERE project_id=${i.ctx.run.projectId} AND run_id=${i.ctx.run.runId}`) as unknown as Array<{
      now: string; deadline_at: string; authority_receipt_sha256: string; target_repository: string; admitted_base: string;
      revision: number; state: string; mode: string }>;
  const row = rows[0];
  if (rows.length !== 1 || !row || row.revision !== i.ctx.run.revision || row.mode !== "build"
    || row.authority_receipt_sha256 !== i.receiptSha256 || row.target_repository !== i.facts.targetRepository.path
    || row.admitted_base !== i.facts.targetRepository.baseCommit || cccPlanningSha256(canonicalCccPrdJson(i.receipt)) !== i.receiptSha256)
    throw new CccPlanningRefusal("CCC_PLANNING_IMPORT_IDENTITY_DRIFT", "import target, revision or consumed receipt differs");
  return { ...row, now: new Date(row.now).toISOString() };
}

function computeLimits(facts: CccPlanningAdmissionFacts, implementation: number, deadline: string, now: string): Limits {
  const maxRequests = Math.min(implementation, CCC_PRD_IMPORT_MAX_REQUESTS);
  const requestedDuration = facts.bounds.maxDurationMs;
  const ceilingDuration = Math.min(requestedDuration, CCC_PRD_IMPORT_MAX_DURATION_MS);
  const maxDurationMs = Math.floor(Math.min(ceilingDuration, Date.parse(deadline) - Date.parse(now) - 30_000));
  const clamps: Array<Limits["clamps"][number]> = [];
  if (implementation > maxRequests) clamps.push({ field: "maxRequests", requested: implementation, applied: maxRequests, reason: "import-ceiling" });
  if (requestedDuration > ceilingDuration) clamps.push({ field: "maxDurationMs", requested: requestedDuration, applied: ceilingDuration, reason: "import-ceiling" });
  if (maxDurationMs < ceilingDuration) clamps.push({ field: "maxDurationMs", requested: ceilingDuration, applied: maxDurationMs, reason: "deadline-headroom" });
  return { maxRequests, maxDurationMs, maxConcurrency: 1, boundsComputedAt: now, clamps };
}

async function admittedStoredPacket(bundle: CccPrdSemanticBundle, plan: CccPrdProductExecutionPlan, deps: CccPlanningImportBridgeDependencies): Promise<CccPrdProductPacketPreflight> {
  const verifierConfinement = await (deps.preflight.inspectVerifierConfinementReadiness ?? inspectVerifierConfinementReadiness)();
  if (!isVerifierConfinementReady(verifierConfinement)) return { kind: "agent_confinement_unavailable", readiness: verifierConfinement };
  return { kind: "packet_admitted", bundle, executionPolicy: plan.policy, semanticProofToolchainPaths: deps.toolchainPaths,
    verifierConfinement, semanticProofSandboxReadiness: await (deps.preflight.inspectSemanticProofSandboxReadiness ?? inspectCccSemanticProofSandboxReadiness)() };
}

/** FNXC:CccPlanningImport 2026-10-16-10:02: PostgreSQL owns effect identity. Frozen bounds and executable bytes precede the native baseline, shared preflight, atomic IM1 intent, transactional importer, link and AU2 release. Restart reuses those exact durable inputs. */
export async function runCccPlanningImportBridge(i: CccPlanningImportBridgeInput, deps: CccPlanningImportBridgeDependencies): Promise<CccPlanningImportBridgeResult> {
  const ctx = { ...i.ctx, stageId: "import" as const }; ctx.signal.throwIfAborted();
  if (ctx.fence.kind !== "planning" || ctx.fence.runId !== ctx.run.runId || ctx.fence.originTaskId !== ctx.run.planningTaskId)
    throw new CccPlanningRefusal("CCC_PLANNING_FENCE_STALE", "import requires the current planning work item");
  const spec = await readCccPlanningSpecReady({ run: ctx.run, specReady: i.specReady, artifacts: ctx.artifacts });
  if (spec.target.repositoryPath !== i.facts.targetRepository.path || spec.target.admittedBase !== i.facts.targetRepository.baseCommit)
    return refuse("CCC_PLANNING_REVIEWED_BYTES_DRIFT", "target differs from the sealed specification");
  let values = await listCccPlanningStageArtifacts(ctx);
  for (const ref of Object.values(spec.reviewed)) {
    const old = await readCccPlanningStageArtifact(ctx, ref);
    const role = old.record.envelope.producer.roleId;
    const latest = currentCccPlanningArtifact(values, old.record.envelope.kind, role === "operator" ? undefined : role);
    if (latest.record.key !== ref.artifactKey || latest.record.envelope.outputDigest !== ref.digest)
      return refuse("CCC_PLANNING_REVIEWED_BYTES_DRIFT", "a newer unreviewed artifact supersedes spec-ready");
  }
  const clock = await readClock(i); const status = await ctx.ledger.inspectCccPlanningRun(ctx.run.runId);
  const authority = values.filter((v) => v.record.envelope.kind === "authority_receipt" && v.record.envelope.stageId === "admission"
    && v.record.envelope.runRevision === 1);
  const buildGrant = authority[0];
  // FNXC:CccPlanningImport 2026-10-16-10:31: Build authority is the exact consumed operator receipt; an admission allocation is not a second grant. Native composition reparses its confirmation, model/action scope and expiry before reaching this bridge.
  if (authority.length !== 1 || !buildGrant || buildGrant.record.envelope.status !== "complete"
    || buildGrant.record.envelope.producer.kind !== "controller" || buildGrant.record.envelope.producer.roleId !== "controller"
    || buildGrant.record.envelope.outputDigest !== i.receiptSha256 || buildGrant.text !== canonicalCccPrdJson(i.receipt)
    || i.receipt.mode !== "build" || i.receipt.project.projectId !== ctx.run.projectId || i.receipt.deadlineAt !== ctx.run.deadlineAt
    || i.receipt.target.repositoryRealpath !== i.facts.targetRepository.path || i.receipt.target.baseCommit !== i.facts.targetRepository.baseCommit
    || i.receipt.phaseCallCaps.implementation !== status.budgets.implementation.allocation || Date.parse(i.receipt.expiresAt) <= Date.parse(clock.now))
    return refuse("CCC_PLANNING_IMPORT_IDENTITY_DRIFT", "Build authority differs from the immutable consumed receipt or target scope");
  const key = cccPlanningImportKey(ctx.run.runId, ctx.run.revision);
  const link = await inspectCccPlanningImportLink(i.layer, ctx.run.runId);
  if (link.kind !== "linked") {
    if (!["running", "spec_ready", "importing"].includes(clock.state)) return { kind: "parked", code: "CCC_PLANNING_IMPORT_REPLAY_REFUSED", message: "run is not eligible to resume the sealed import" };
    // A pre-link operator resume returns to running. Revalidate above, then restore the existing native phase under the new lease; never create another execution identity.
    if (clock.state === "running") await ctx.ledger.transitionCccPlanningRunState({ runId: ctx.run.runId, from: "running", to: "spec_ready", stateCode: null, fence: ctx.fence });
    if (clock.state === "running" || clock.state === "spec_ready") await ctx.ledger.transitionCccPlanningRunState({ runId: ctx.run.runId, from: "spec_ready", to: "importing", stateCode: null, fence: ctx.fence });
  }
  const storedFacts = values.filter((v) => v.record.envelope.kind === "admission_facts");
  if (storedFacts.length > 1) throw new CccPlanningRefusal("CCC_PLANNING_IMPORT_IDENTITY_DRIFT", "multiple admission-facts artifacts");
  const limits = storedFacts[0] ? parseCccPlanningArtifactJson<FactsArtifact>(storedFacts[0]).bounds
    : computeLimits(i.facts, status.budgets.implementation.allocation, clock.deadline_at, clock.now);
  const facts: CccPlanningAdmissionFacts = { ...i.facts, targetRepository: { path: spec.target.repositoryPath, baseCommit: spec.verifierBaseline.predictedCommitOid }, bounds: bundleBounds(limits) };
  if (storedFacts[0]) {
    const stored = parseCccPlanningArtifactJson<FactsArtifact>(storedFacts[0]);
    if (!exact({ ...stored, bounds: bundleBounds(stored.bounds) }, facts))
      throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_SLOT_CONFLICT", "caller scope differs from the immutable import admission facts");
  }
  let compiled: CccPlanningCompiledPacket | null = null;
  const storedBundle = values.find((v) => v.record.envelope.kind === "bundle");
  const packetComplete = ["admission_facts", "authorship_receipt", "packet_manifest", "sidecar", "bundle", "execution_plan"]
    .every((kind) => values.some((v) => v.record.envelope.kind === kind && v.record.envelope.status === "complete"));
  let bundle: CccPrdSemanticBundle;
  let plan: CccPrdProductExecutionPlan;
  const routing = parseCccPlanningArtifactJson<CccPlanningRoutingPlanV1>(await readCccPlanningStageArtifact(ctx, spec.reviewed.routingPlan));
  if (storedBundle && packetComplete) {
    bundle = parseCccPlanningArtifactJson<CccPrdSemanticBundle>(storedBundle);
    plan = parseCccPlanningArtifactJson<CccPrdProductExecutionPlan>(requireCccPlanningArtifact(values, "execution_plan"));
    if (!exact(bundle.bounds, facts.bounds) || !exact(bundle.targetRepository, facts.targetRepository) || !exact(plan, executionPlan(bundle, routing)))
      throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_SLOT_CONFLICT", "stored import bytes differ from the reviewed request");
  } else {
    if (limits.maxDurationMs <= 0 || limits.maxRequests <= 0) {
      await ctx.ledger.transitionCccPlanningRunState({ runId: ctx.run.runId, from: "importing", to: "budget_exhausted", stateCode: "CCC_PLANNING_BUILD_FIT_INSUFFICIENT", fence: ctx.fence });
      return { kind: "budget_exhausted", code: "CCC_PLANNING_BUILD_FIT_INSUFFICIENT" };
    }
    try { compiled = await deps.compile(facts); bundle = compiled.bundle; plan = executionPlan(bundle, routing); }
    catch (error) {
      if (error instanceof CccPlanningRefusal) return refuse(error.code, error.message);
      throw error;
    }
  }
  const routeFailure = admitRoutes(plan, i.pins);
  if (routeFailure) return refuse("CCC_PLANNING_ROUTE_NOT_ADMITTED", routeFailure);
  if (link.kind === "none") {
    const taskPlan = parseCccPlanningArtifactJson<CccPlanningTaskPlanV1>(await readCccPlanningStageArtifact(ctx, spec.reviewed.taskPlan));
    const schedule = simulateCccPlanningSchedule(taskPlan, CCC_PLANNING_BUDGET_POLICY_V1);
    if (schedule.diagnostics.length) return refuse("CCC_PLANNING_GRAPH_INADMISSIBLE", canonicalCccPrdJson(schedule.diagnostics));
    const fit = assessCccBuildFit({ providerTasks: plan.policy.routes.length, modelProofNodes: 0, campaignCriticalPathMs: schedule.campaignCriticalPathMs,
      remainingImplementation: status.budgets.implementation.allocation, remainingReviewProof: status.budgets.reviewProof.allocation - status.budgets.reviewProof.spent,
      remainingDeadlineMs: Date.parse(clock.deadline_at) - Date.parse(clock.now), maxDurationMs: limits.maxDurationMs });
    if (!fit.ok) {
      await ctx.ledger.transitionCccPlanningRunState({ runId: ctx.run.runId, from: "importing", to: "budget_exhausted", stateCode: fit.code, fence: ctx.fence });
      return { kind: "budget_exhausted", code: fit.code };
    }
  }
  if (!packetComplete) {
    const inputs = [i.specReady, ...Object.values(spec.reviewed)];
    const publish = async (kind: Parameters<typeof publishCccPlanningControllerArtifact>[1]["kind"], slot: string, content: unknown) =>
      publishCccPlanningControllerArtifact(ctx, { kind, slot, contentSchema: `ccc-planning.${kind.replaceAll("_", "-")}.v1`, content: { type: "json", value: content }, inputs });
    await publish("admission_facts", "facts", { ...facts, bounds: limits });
    await publish("authorship_receipt", "authorship", compiled!.authorship);
    await publish("packet_manifest", "manifest", compiled!.manifest);
    await publish("sidecar", "sidecar", compiled!.sidecar);
    await publish("bundle", "bundle", bundle);
    await publish("execution_plan", "execution", plan);
    await deps.hooks?.afterPublish?.();
    values = await listCccPlanningStageArtifacts(ctx);
  }
  if (link.kind !== "linked") {
    const baseline = await (deps.ensureBaseline ?? ensureCccPlanningBuildBaseline)({ layer: i.layer, run: ctx.run, specReady: i.specReady,
      targetRoot: spec.target.repositoryPath, fence: ctx.fence });
    if (baseline.b1 !== bundle.targetRepository.baseCommit) return { kind: "parked", code: "CCC_PLANNING_BUILD_BASELINE_MISMATCH", message: "baseline differs from the compiled B1" };
    const admitted = compiled ? await preflightCccPrdProductPacket({ mode: "import", packet: compiled.packet,
      expectedTarget: facts.targetRepository.path, expectedBase: facts.targetRepository.baseCommit, executionPlan: plan, requestFloor: "check" }, deps.preflight)
      : await admittedStoredPacket(bundle, plan, deps);
    if (admitted.kind !== "packet_admitted") return refuse(admitted.kind === "product_refusal" ? admitted.code : admitted.kind === "compile_refusal" ? "CCC_PLANNING_GRAPH_INADMISSIBLE" : "CCC_PLANNING_SANDBOX_UNAVAILABLE", canonicalCccPrdJson(admitted));
    const target = await preflightCccPrdProductTarget(admitted, { projectId: ctx.run.projectId, projectPath: facts.targetRepository.path, layer: i.layer }, { mode: "import", idempotencyKey: key }, deps.preflight);
    if (target.kind !== "admitted") return refuse(target.code, target.message);
    if (target.importBlocker) return { kind: "parked", code: "CCC_PLANNING_SANDBOX_UNAVAILABLE", message: "semantic-proof sandbox is unavailable" };
    if (link.kind === "none") {
      values = await listCccPlanningStageArtifacts(ctx);
      const transition = requireCccPlanningArtifact(values, "build_transition"); const grant = requireCccPlanningArtifact(values, "admission_grant");
      const closure: CccPlanningImportClosure = { ...spec.reviewed, admissionGrant: cccPlanningArtifactRef(grant), buildGrant: cccPlanningArtifactRef(buildGrant), buildTransition: cccPlanningArtifactRef(transition) };
      const intent: CccPlanningImportIntentV1 = { schema: "ccc-planning.import-intent.v1", runId: ctx.run.runId, runRevision: ctx.run.revision,
        idempotencyKey: key, bundleHash: bundle.bundleHash, packetHash: bundle.sourceHash, sidecarHash: bundle.sidecarHash,
        executionPolicyDigest: cccPlanningSha256(canonicalCccPrdJson(plan.policy)), targetRepository: facts.targetRepository.path,
        targetBase: bundle.targetRepository.baseCommit, targetHead: target.targetHead, baselineBranchRef: baseline.branchRef,
        buildTransitionRef: cccPlanningArtifactRef(transition), limits, closure, closureDigest: computeCccPlanningClosureDigest(Object.values(closure)), receiptSha256: i.receiptSha256 };
      await recordCccPlanningImportIntent(i.layer, { runId: ctx.run.runId, intent, fence: ctx.fence });
      await deps.hooks?.afterIntent?.();
    } else if (link.intent.bundleHash !== bundle.bundleHash || !exact(link.intent.limits, limits)) return { kind: "parked", code: "CCC_PLANNING_IMPORT_IDENTITY_DRIFT", message: "intent and stored bundle differ" };
    ctx.signal.throwIfAborted();
    const inspected = await (deps.inspectCccPrdImport ?? inspectCccPrdImport)({ idempotencyKey: key, layer: i.layer, rootDir: facts.targetRepository.path });
    if (inspected && (inspected.bundleHash !== bundle.bundleHash || inspected.targetBase !== bundle.targetRepository.baseCommit || inspected.targetRepository !== facts.targetRepository.path))
      return { kind: "parked", code: "CCC_PLANNING_IMPORT_IDENTITY_DRIFT", message: "native import identity differs from the persisted intent" };
    if (inspected?.state === "stopped") return { kind: "parked", code: "CCC_PLANNING_IMPORT_STOPPED", message: "native campaign was stopped" };
    if (!inspected) await (deps.importCccPrdBundle ?? importCccPrdBundle)({ bundle, executionPolicy: plan.policy, idempotencyKey: key,
      layer: i.layer, store: i.store, rootDir: facts.targetRepository.path, semanticProofToolchainPaths: deps.toolchainPaths });
    else if (inspected.state !== "active") await (deps.reconcileCccPrdImport ?? reconcileCccPrdImport)({ idempotencyKey: key, layer: i.layer, store: i.store, rootDir: facts.targetRepository.path });
    await linkCccPlanningImport(i.layer, { runId: ctx.run.runId, fence: ctx.fence, release: "awaiting_operator" });
  }
  const linked = await inspectCccPlanningImportLink(i.layer, ctx.run.runId);
  if (linked.kind !== "linked") throw new CccPlanningRefusal("CCC_PLANNING_IMPORT_IDENTITY_DRIFT", "native import link disappeared");
  const entrySemantic = bundle.workflows[0]?.entryTaskIds[0];
  const members = await i.layer.db.execute(sql`SELECT native_id FROM project.ccc_prd_import_entities WHERE project_id=${ctx.run.projectId}
    AND import_id=${linked.receipt.importId} AND entity_type='task' AND entity_id=${entrySemantic}`) as unknown as Array<{ native_id: string }>;
  if (members.length !== 1) throw new CccPlanningRefusal("CCC_PLANNING_IMPORT_IDENTITY_DRIFT", "native import has no unique entry task");
  const released = await (deps.release ?? releaseCccPlanningLiveExecution)({ store: i.store, rootDir: facts.targetRepository.path, entryTaskId: members[0]!.native_id,
    receipt: i.receipt, receiptSha256: i.receiptSha256, run: { runId: ctx.run.runId, runRevision: ctx.run.revision, deadlineAt: ctx.run.deadlineAt,
      implementationCallsRemaining: limits.maxRequests, compiledProviderTaskCount: plan.policy.routes.length, writerProviderId: plan.policy.routes[0]!.providerId },
    observeBaseline: deps.observeBaseline ?? (async () => { throw new CccPlanningRefusal("CCC_PLANNING_BUILD_BASELINE_MISMATCH", "native baseline observer is required"); }) });
  const receiptArtifact = requireCccPlanningArtifact(await listCccPlanningStageArtifacts(ctx), "import_receipt");
  return { kind: "imported", importKey: key, importId: linked.receipt.importId, bundleHash: bundle.bundleHash,
    receiptKey: receiptArtifact.record.key, replayed: link.kind !== "none", release: released.kind };
}
