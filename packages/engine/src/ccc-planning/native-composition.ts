import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { cccPlanningPolicyDigest, cccPlanningRole, CccPlanningRefusal, reconcileCccPlanningCampaignOutcome,
  recordRunAuditEvent, type AsyncDataLayer, type CccPlanningRunCustody, type Settings, type TaskStore } from "@fusion/core";
import { createCccStreamGuard } from "../ccc-confinement/degenerate-output.js";
import { discoverCccToolchain } from "../ccc-confinement/toolchain-discovery.js";
import { CCC_FUSION_PROFILE } from "../cli-agent/ccc-subscription-policy.js";
import { readNativeCccPlanningAuthority, nativeCccPlanningPins, createNativeCccPlanningPinCheck, type NativeCccPlanningPin } from "./native-context.js";
import { resolveNativeCccPlanningQualification } from "./g0-native.js";
import { createNativeCccPlanningCompiler } from "./native-compilation.js";
import { createNativeCccPlanningPreflight } from "./native-preflight.js";
import { nativeCccPlanningPromptPacket } from "./native-prompts.js";
import { createNativeCccPlanningRoleResolver } from "./native-publication.js";
import { renderCccPlanningPrompt } from "./prompts.js";
import { createCccPlanningArtifactPort, createCccPlanningLedgerPort, type CccPlanningSessionFactory, type CccPlanningStageContext } from "./ports.js";
import { createCccPlanningSessionFactory, type CccPlanningSessionOpen } from "./session-factory.js";
import { createCccPlanningFrontStages } from "./stages/preflight.js";
import { createCccPlanningBackStages } from "./stages/specready.js";
import { cccPlanningArtifactRef, listCccPlanningStageArtifacts, readCccPlanningStageArtifact, requireCccPlanningArtifact } from "./stages/shared.js";
import { createCccPlanningResearchTools } from "./stages/research.js";
import { createCccPlanningReviewPort } from "./review-port.js";
import type { CccPlanningAdmissionFacts } from "./packet.js";
import type { NativeCccPlanningTechnicalProof } from "./native-technical-proof.js";
export { resolveNativeCccPlanningWriterPolicy } from "./native-context.js";

type Input = Readonly<{ layer: AsyncDataLayer; store: TaskStore; rootDir: string; fusionDir: string;
  getSettings(): Promise<Settings>; runtimeDistRoot: string | null }>;

/** FNXC:CccPlanningNativeComposition 2026-10-16-10:00: Runtime startup only binds native ports. Receipt, settings, scratch and sandbox work is lazy and belongs to an admitted run, never the engine's startup directory. */
export async function createNativeCccPlanningComposition(input: Input) {
  const ledger = createCccPlanningLedgerPort(input.layer); const artifacts = createCccPlanningArtifactPort(input.layer);
  const states = new Map<string, Promise<Awaited<ReturnType<typeof initialize>>>>();
  const stateFor = (run: CccPlanningRunCustody) => {
    const key = `${run.runId}:${run.runtimeDistManifestSha256}`;
    let state = states.get(key);
    if (!state) { state = initialize(run); states.set(key, state); state.catch(() => { if (states.get(key) === state) states.delete(key); }); }
    return state;
  };
  const promptFor = async (open: CccPlanningSessionOpen) => {
    const state = await stateFor(open.run);
    const values = await Promise.all(open.inputs.map((ref) => readCccPlanningStageArtifact({ run: open.run, artifacts }, ref)));
    return renderCccPlanningPrompt(open.roleId, nativeCccPlanningPromptPacket(open, values, state.receipt)).prompt;
  };
  const normalResolver = createNativeCccPlanningRoleResolver({ artifacts, promptFor });
  async function initialize(run: CccPlanningRunCustody) {
    const receipt = await readNativeCccPlanningAuthority({ layer: input.layer, run });
    if (receipt.target.repositoryRealpath !== input.rootDir) throw new CccPlanningRefusal("CCC_PLANNING_TARGET_NOT_DISPOSABLE", "native target differs from the engine project root");
    const values = await listCccPlanningStageArtifacts({ run, artifacts });
    const authority = requireCccPlanningArtifact(values, "authority_receipt", "controller", "admission");
    const existing = values.find((v) => v.record.envelope.kind === "tool_fidelity_receipt" && v.record.envelope.stageId === "preflight");
    const settings = await input.getSettings();
    const currentPins = nativeCccPlanningPins(settings.customProviders ?? [], receipt);
    let pins: readonly NativeCccPlanningPin[] = currentPins;
    if (existing) {
      const persisted = (JSON.parse(existing.text) as { providerPins?: readonly NativeCccPlanningPin[] }).providerPins;
      if (!persisted || persisted.length !== 3 || currentPins.some((pin) => !persisted.some((p) => p.modelId === pin.modelId && p.providerId === pin.providerId)))
        throw new CccPlanningRefusal("CCC_PLANNING_ROUTE_NOT_ADMITTED", "preflight has no exact three-provider settings snapshot");
      pins = Object.freeze(persisted.map((pin) => Object.freeze({ ...pin })));
    }
    const providerPinCheck = createNativeCccPlanningPinCheck(pins); providerPinCheck(settings.customProviders ?? []);
    const shell = await resolveNativeCccPlanningQualification(receipt);
    const technicalProof: NativeCccPlanningTechnicalProof = { schema: "ccc-planning.native-technical-proof.v1", runId: run.runId,
      authority: cccPlanningArtifactRef(authority), runtimeDistManifestSha256: run.runtimeDistManifestSha256, policyDigest: cccPlanningPolicyDigest(),
      grantDigest: run.grantDigest, targetRepository: receipt.target.repositoryRealpath, admittedBase: receipt.target.baseCommit };
    const preflight = createNativeCccPlanningPreflight({ runId: run.runId, receipt, pins, technicalProof, shell });
    const scratchRoot = join(receipt.target.scratchRoot, "tmp"); await mkdir(scratchRoot, { recursive: true, mode: 0o700 });
    const sessions = createCccPlanningSessionFactory({ profile: CCC_FUSION_PROFILE, scratchRoot, ledger, artifacts,
      resolveTarget: async (current) => {
        if (current.runId !== run.runId || current.runtimeDistManifestSha256 !== run.runtimeDistManifestSha256 || current.grantDigest !== run.grantDigest)
          throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_RUN_MISMATCH", "native session escaped run custody");
        return { repository: receipt.target.repositoryRealpath, admittedBase: receipt.target.baseCommit, admittedTree: receipt.target.baseTree, policyDigest: technicalProof.policyDigest };
      },
      resolveProvider: async (open) => {
        const pin = pins.find((p) => p.modelId === cccPlanningRole(open.roleId).modelId);
        if (!pin) throw new CccPlanningRefusal("CCC_PLANNING_REJECTED_MODEL_IDENTITY", "native role has no admitted exact provider"); return pin.providerId;
      },
      resolveRole: async (open) => {
        if (open.preflight) return preflight.resolveRole(open);
        const publication = await normalResolver(open);
        return open.stageId === "research" ? { ...publication, additionalTools: () => createCccPlanningResearchTools({ open, ledger, artifacts }) } : publication;
      },
      createStreamGuard: () => createCccStreamGuard(), providerPinCheck, preflightShell: shell,
      prepareSession: preflight.prepareSession, onAcknowledgedAttempt: preflight.onAcknowledgedAttempt,
      recordAttemptFact: async (fact) => { await recordRunAuditEvent(input.layer, { taskId: run.planningTaskId, agentId: "ccc-planning-native",
        runId: run.runId, domain: "process", mutationType: `ccc-planning:${fact.kind}`, target: fact.turnKey,
        metadata: fact.kind === "session-summary" ? { kind: fact.kind, providerCalls: fact.providerCalls, artifactCount: fact.artifactCount,
          verdictCount: fact.verdictCount, completed: fact.completed, tools: fact.tools }
          : { kind: fact.kind, ...(fact.elapsedMs === undefined ? {} : { elapsedMs: fact.elapsedMs }) } }); },
    });
    return { receipt, preflight, sessions };
  }
  const sessions: CccPlanningSessionFactory = Object.freeze({ open: async (open: CccPlanningSessionOpen) => (await stateFor(open.run)).sessions.open(open) });
  const admissionFacts = async (ctx: CccPlanningStageContext): Promise<CccPlanningAdmissionFacts> => {
    const { receipt } = await stateFor(ctx.run);
    const maxDurationMs = Date.parse(receipt.deadlineAt) - Date.parse(receipt.issuedAt);
    if (!Number.isSafeInteger(maxDurationMs) || maxDurationMs <= 0) throw new CccPlanningRefusal("CCC_PLANNING_GRAPH_INADMISSIBLE", "admitted duration is invalid");
    return { targetRepository: { path: receipt.target.repositoryRealpath, baseCommit: receipt.target.baseCommit },
      admittedWriteRoots: [{ path: join(receipt.target.repositoryRealpath, "src"), purpose: "Requested application source" },
        { path: join(receipt.target.repositoryRealpath, "bin"), purpose: "Requested command entry points" },
        { path: join(receipt.target.repositoryRealpath, ".fusion"), purpose: "Native task artifacts" }],
      bounds: { maxRequests: receipt.phaseCallCaps.implementation || receipt.phaseCallCaps.planning, maxDurationMs, maxConcurrency: 1 }, protectedActions: [] };
  };
  const compiler = createNativeCccPlanningCompiler({ ...input, admissionFacts });
  const front = createCccPlanningFrontStages({ promptFor, runPreflight: async (ctx) => (await stateFor(ctx.run)).preflight.runPreflight(ctx) });
  const back = createCccPlanningBackStages({ promptFor, admissionFacts, preparationCompile: compiler.preparationCompile,
    resolveTarget: async (ctx) => {
      const { receipt } = await stateFor(ctx.run); const toolchain = await discoverCccToolchain({});
      const task = toolchain.utilities.find((entry) => entry.name === "task");
      if (!task) throw new CccPlanningRefusal("CCC_PLANNING_CONFINEMENT_UNQUALIFIED", "qualified task executable is missing");
      return { targetRoot: receipt.target.repositoryRealpath, taskExecutable: task.path, nodeExecutable: toolchain.node.path };
    } });
  return Object.freeze({ stages: Object.freeze({ ...front, ...back, import: compiler.importStage }), sessions, ledger, artifacts,
    linkedOutcomePorts: Object.freeze({ reconcileLinkedOutcome: reconcileCccPlanningCampaignOutcome }),
    reviewPort: createCccPlanningReviewPort({ layer: input.layer, ledger, artifacts, sessions, promptFor }) });
}
