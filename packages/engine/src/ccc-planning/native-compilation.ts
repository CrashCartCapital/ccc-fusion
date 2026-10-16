import { readFile, realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { CCC_PRD_SEMANTIC_PROOF_HOST_ID, CccPlanningRefusal, WorkflowExtensionRegistry, canonicalCccPrdJson,
  type AsyncDataLayer, type CccPlanningAcceptanceCasesV1, type CccPlanningArtifactEnvelopeV1, type CccPlanningRequirementMapV1,
  type CccPlanningRoutingPlanV1, type CccPlanningSpecReadyV1, type CccPlanningTaskPlanV1, type CccPlanningVerifierBundleV1,
  type CccPrdSemanticProofToolchainPaths, type TaskStore } from "@fusion/core";
import { bootstrapCccCampaignProofAdmissionHost } from "../ccc-campaign-proof-host.js";
import { discoverCccToolchain } from "../ccc-confinement/toolchain-discovery.js";
import { authorCccPrdPacket } from "../ccc-prd/authoring.js";
import { compileCccPrdProductBundle } from "../ccc-prd/product-import-preflight.js";
import { runCccPlanningG4 } from "./gates.js";
import { materializeCccPlanningPacket, type CccPlanningAdmissionFacts } from "./packet.js";
import { assertCccPlanningAuthorshipReceiptMatches, buildCccPlanningAuthoringProposal,
  buildCccPlanningAuthorshipReceipt, createCccPlanningAuthoringAdapter } from "./proposal.js";
import type { CccPlanningStageContext } from "./ports.js";
import { projectCccPlanningSources } from "./source-projection.js";
import { parseCccPlanningArtifactJson, readCccPlanningStageArtifact } from "./stages/shared.js";
import { prepareCccPlanningVerifier } from "./verifier-prep.js";
import { readNativeCccPlanningAuthority, nativeCccPlanningPins } from "./native-context.js";
import { runCccPlanningImportBridge } from "./import-bridge.js";
import { createCccPlanningImportStage } from "./stages/import.js";
import { cccPlanningArtifactRef, cccPlanningSha256, listCccPlanningStageArtifacts, requireCccPlanningArtifact } from "./stages/shared.js";
import { readCccPlanningSpecReady } from "./spec-ready.js";
import { runCccPlanningGit } from "./verifier-baseline-recipe.js";
import type { CccToolFidelityReceipt } from "./tool-fidelity-preflight.js";
import { readCccPlanningOperatorAnswers } from "./request-context.js";

export type CccPlanningReviewedRefs = CccPlanningSpecReadyV1["reviewed"];
export type CccPlanningCompileInput = Readonly<{ ctx: CccPlanningStageContext; reviewed: CccPlanningReviewedRefs;
  facts: CccPlanningAdmissionFacts; scratchRoot: string; registry: WorkflowExtensionRegistry;
  toolchainPaths: CccPrdSemanticProofToolchainPaths; semanticProofCustodyRepositoryRoot?: string }>;

/** FNXC:CccPlanningNativeCompile 2026-10-16-09:55: Compilation derives controller grammar from immutable reviewed model artifacts and calls the same executable author and compiler as native PRD import. It creates no task, workflow, artifact or provider effect. */
export async function compileCccPlanningReviewedPacket(i: CccPlanningCompileInput) {
  i.ctx.signal.throwIfAborted();
  const artifacts = Object.fromEntries(await Promise.all(Object.entries(i.reviewed).map(async ([name, ref]) =>
    [name, await readCccPlanningStageArtifact(i.ctx, ref)] as const)));
  for (const name of ["requirementMap", "finalPrd", "technicalAnnex", "taskPlan", "verifierBundle"] as const) {
    if (artifacts[name]!.record.envelope.producer.kind !== "model" || artifacts[name]!.record.envelope.status !== "complete")
      throw new CccPlanningRefusal("CCC_PLANNING_REVIEWED_BYTES_DRIFT", `${name} is not its complete reviewed model artifact`);
  }
  const requirementMap = parseCccPlanningArtifactJson<CccPlanningRequirementMapV1>(artifacts.requirementMap!);
  const taskPlan = parseCccPlanningArtifactJson<CccPlanningTaskPlanV1>(artifacts.taskPlan!);
  const verifierBundle = parseCccPlanningArtifactJson<CccPlanningVerifierBundleV1>(artifacts.verifierBundle!);
  const routingPlan = parseCccPlanningArtifactJson<CccPlanningRoutingPlanV1>(artifacts.routingPlan!);
  const acceptanceCases = parseCccPlanningArtifactJson<CccPlanningAcceptanceCasesV1>(artifacts.acceptanceCases!);
  const operatorAnswers = await readCccPlanningOperatorAnswers(i.ctx, artifacts.acceptanceCases!);
  const sources = projectCccPlanningSources({ originalRequest: Buffer.from(artifacts.originalRequest!.text), requirementMap,
    taskPlan, verifierBundle, facts: i.facts, operatorAnswers });
  const proposal = buildCccPlanningAuthoringProposal({ sources, requirementMap, taskPlan, verifierBundle, facts: i.facts });
  const diagnostics = runCccPlanningG4({ taskPlan, proposal, sources, acceptanceCases, requirementMap,
    requestArtifactDigest: artifacts.originalRequest!.record.envelope.outputDigest, verifierBundle });
  if (diagnostics.length) throw new CccPlanningRefusal("CCC_PLANNING_GRAPH_INADMISSIBLE", diagnostics.map((d) => `${d.code}: ${d.message}`).join("; "));
  const producers = ["requirementMap", "finalPrd", "technicalAnnex", "taskPlan", "verifierBundle"].map((name) => artifacts[name]!.record.envelope as CccPlanningArtifactEnvelopeV1);
  const identity = { proposal, producers, runId: i.ctx.run.runId, runRevision: i.ctx.run.revision };
  const authorship = buildCccPlanningAuthorshipReceipt(identity);
  const packet = await materializeCccPlanningPacket({ scratchRoot: i.scratchRoot, runId: i.ctx.run.runId, runRevision: i.ctx.run.revision, sources });
  const authored = await authorCccPrdPacket({ ...packet, adapter: createCccPlanningAuthoringAdapter(identity), semanticProofContract: "v2",
    constraints: { targetRepository: i.facts.targetRepository, bounds: i.facts.bounds, maxReviewItems: 256 },
    semanticProofToolchainPaths: i.toolchainPaths, workflowExtensionRegistry: i.registry,
    ...(i.semanticProofCustodyRepositoryRoot ? { semanticProofCustodyRepositoryRoot: i.semanticProofCustodyRepositoryRoot } : {}) });
  if (authored.kind === "refusal") throw new CccPlanningRefusal("CCC_PLANNING_GRAPH_INADMISSIBLE", authored.diagnostics.map((d) => `${d.code}: ${d.message}`).join("; "));
  assertCccPlanningAuthorshipReceiptMatches({ receipt: authorship, provenance: authored.sidecar.provenance, runId: i.ctx.run.runId, runRevision: i.ctx.run.revision });
  const sidecarPath = join(packet.rootDir, "sidecar.json");
  await writeFile(sidecarPath, canonicalCccPrdJson(authored.sidecar), { flag: "wx", mode: 0o600 });
  const bundle = compileCccPrdProductBundle({ ...packet, sidecarPath, expectedTarget: i.facts.targetRepository.path, expectedBase: i.facts.targetRepository.baseCommit });
  if (bundle.kind === "refusal") throw new CccPlanningRefusal("CCC_PLANNING_GRAPH_INADMISSIBLE", canonicalCccPrdJson(bundle.diagnostics ?? []));
  if (bundle.schema !== "ccc-prd.bundle.v2") throw new CccPlanningRefusal("CCC_PLANNING_GRAPH_INADMISSIBLE", "planning requires an executable semantic bundle v2");
  return { packet: { ...packet, sidecarPath }, bundle, sidecar: authored.sidecar, authorship, proposal, sources, taskPlan, routingPlan,
    verifierBundle, manifest: JSON.parse(await readFile(packet.manifestPath, "utf8")) as unknown };
}

export type CccPlanningCompiledPacket = Awaited<ReturnType<typeof compileCccPlanningReviewedPacket>>;
export async function resolveNativeCccPlanningCompileTools(runtimeDistRoot: string | null) {
  if (runtimeDistRoot === null) throw new CccPlanningRefusal("CCC_PLANNING_RUNTIME_NOT_PERMITTED", "native executable authoring requires the installed runtime dist");
  const toolchain = await discoverCccToolchain({});
  const task = toolchain.utilities.find((entry) => entry.name === "task" || entry.path.endsWith("/task"));
  if (!task) throw new CccPlanningRefusal("CCC_PLANNING_CONFINEMENT_UNQUALIFIED", "sealed task executable is unavailable");
  const toolchainPaths: CccPrdSemanticProofToolchainPaths = { taskExecutablePath: task.path, nodeExecutablePath: toolchain.node.path,
    proofHost: { id: CCC_PRD_SEMANTIC_PROOF_HOST_ID, executablePath: await realpath(join(runtimeDistRoot, "ccc-campaign-proof-admission.js")) } };
  const registry = await bootstrapCccCampaignProofAdmissionHost({ builtRootPath: runtimeDistRoot, registry: new WorkflowExtensionRegistry() });
  return { toolchainPaths, registry, toolchainDigest: toolchain.toolchainSha256 };
}

export function createNativeCccPlanningCompiler(input: Readonly<{ layer: AsyncDataLayer; store: TaskStore; rootDir: string;
  runtimeDistRoot: string | null; admissionFacts(ctx: CccPlanningStageContext): Promise<CccPlanningAdmissionFacts> }>) {
  const importStage = createCccPlanningImportStage(async (ctx) => {
    const receipt = await readNativeCccPlanningAuthority({ layer: input.layer, run: ctx.run });
    const values = await listCccPlanningStageArtifacts(ctx);
    const preflight = parseCccPlanningArtifactJson<CccToolFidelityReceipt>(requireCccPlanningArtifact(values, "tool_fidelity_receipt", "controller", "preflight"));
    const pins = nativeCccPlanningPins((await input.store.getSettings()).customProviders ?? [], receipt);
    if (!preflight.passed || pins.length !== 3 || pins.some((pin) => !preflight.lineages.some((lineage) => lineage.providerId === pin.providerId
      && lineage.modelId === pin.modelId && lineage.settingsEntrySha256 === pin.settingsEntrySha256)))
      throw new CccPlanningRefusal("CCC_PLANNING_ROUTE_NOT_ADMITTED", "provider pins drifted after tool-fidelity admission");
    const specReady = cccPlanningArtifactRef(requireCccPlanningArtifact(values, "spec_ready"));
    const spec = await readCccPlanningSpecReady({ run: ctx.run, specReady, artifacts: ctx.artifacts });
    const tools = await resolveNativeCccPlanningCompileTools(input.runtimeDistRoot);
    const disposers: Array<() => Promise<void>> = [];
    try {
      return await runCccPlanningImportBridge({ layer: input.layer, store: input.store, ctx, specReady, facts: await input.admissionFacts(ctx),
        pins: pins.map((pin) => ({ ...pin, family: pin.modelId.startsWith("glm/") ? "glm" as const : "minimax" as const, modelId: pin.modelId as "glm/glm-5.3" | "glm/glm-5.3-flash" | "minimax/MiniMax-M3" })),
        receipt, receiptSha256: cccPlanningSha256(canonicalCccPrdJson(receipt)) }, {
        toolchainPaths: tools.toolchainPaths,
        compile: async (facts) => {
          const verifier = parseCccPlanningArtifactJson<CccPlanningVerifierBundleV1>(await readCccPlanningStageArtifact(ctx, spec.reviewed.verifierBundle));
          const prepared = await prepareCccPlanningVerifier({ targetRoot: input.rootDir, b0: spec.target.admittedBase, verifierBundle: verifier });
          disposers.push(prepared.dispose);
          if (canonicalCccPrdJson(prepared.verifierBaseline) !== canonicalCccPrdJson(spec.verifierBaseline))
            throw new CccPlanningRefusal("CCC_PLANNING_BUILD_BASELINE_MISMATCH", "disposable B1 objects/tree differ from the sealed baseline");
          return compileCccPlanningReviewedPacket({ ctx, reviewed: spec.reviewed, facts, scratchRoot: prepared.b0Snapshot.scratchRoot,
            semanticProofCustodyRepositoryRoot: prepared.b0Snapshot.proofRoot, ...tools });
        },
        preflight: { resolveSemanticProofToolchainPaths: () => tools.toolchainPaths,
          readTargetHead: async (root) => (await runCccPlanningGit(root, ["rev-parse", "HEAD"])).toString().trim() },
        observeBaseline: async (commit) => {
          const parents = (await runCccPlanningGit(input.rootDir, ["rev-list", "--parents", "-n", "1", commit])).toString().trim().split(" ");
          const changedPaths = (await runCccPlanningGit(input.rootDir, ["diff-tree", "--no-commit-id", "--name-only", "-r", commit])).toString().trim().split("\n").filter(Boolean);
          return { commit: parents[0]!, firstParent: parents[1] ?? "", changedPaths };
        },
      });
    } finally { for (const dispose of disposers) await dispose(); }
  });
  return { preparationCompile: async (ctx: CccPlanningStageContext, reviewed: CccPlanningReviewedRefs): Promise<CccPlanningSpecReadyV1["preparationCompile"]> => {
    const facts = await input.admissionFacts(ctx);
    if (facts.targetRepository.path !== input.rootDir) throw new CccPlanningRefusal("CCC_PLANNING_REVIEWED_BYTES_DRIFT", "preparation target differs from the bound native project");
    const verifier = parseCccPlanningArtifactJson<CccPlanningVerifierBundleV1>(await readCccPlanningStageArtifact(ctx, reviewed.verifierBundle));
    const tools = await resolveNativeCccPlanningCompileTools(input.runtimeDistRoot);
    const prepared = await prepareCccPlanningVerifier({ targetRoot: input.rootDir, b0: facts.targetRepository.baseCommit, verifierBundle: verifier,
      taskExecutable: tools.toolchainPaths.taskExecutablePath, nodeExecutable: tools.toolchainPaths.nodeExecutablePath });
    try {
      const target = prepared.b0Snapshot.proofRoot;
      const cloneFacts: CccPlanningAdmissionFacts = { ...facts, targetRepository: { path: target, baseCommit: prepared.verifierBaseline.predictedCommitOid },
        admittedWriteRoots: facts.admittedWriteRoots.map((root) => {
          if (!root.path.startsWith(`${input.rootDir}/`)) throw new CccPlanningRefusal("CCC_PLANNING_GRAPH_INADMISSIBLE", "admitted write root escapes the native project");
          return { ...root, path: `${target}${root.path.slice(input.rootDir.length)}` };
        }) };
      const result = await compileCccPlanningReviewedPacket({ ctx, reviewed, facts: cloneFacts, scratchRoot: prepared.b0Snapshot.scratchRoot, ...tools });
      return { targetKind: "disposable_clone", packetHash: result.bundle.sourceHash, sidecarHash: result.bundle.sidecarHash,
        bundleHash: result.bundle.bundleHash, toolchainDigest: tools.toolchainDigest, diagnostics: [] };
    } finally { await prepared.dispose(); }
  }, importStage };
}
