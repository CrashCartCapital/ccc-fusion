import { canonicalCccPrdJson, CccPlanningRefusal, validateCccPlanningVerifierBundleV1,
  type CccPlanningArtifactRef, type CccPlanningSpecReadyV1, type CccPlanningVerifierBundleV1, type CccReviewVerdict } from "@fusion/core";
import type { CccPlanningAdmissionFacts } from "../packet.js";
import type { CccPlanningStageContext, CccPlanningStageFn } from "../ports.js";
import { prepareCccPlanningVerifier, runCccPlanningOracleGate } from "../verifier-prep.js";
import { validateCccPlanningPlanArtifacts } from "./plan.js";
import { inspectCccPlanningDraft, type CccPlanningRepairClaim } from "./review.js";
import { assertCccPlanningArtifactInputs, cccPlanningArtifactRef, cccPlanningSha256, listCccPlanningStageArtifacts, parseCccPlanningArtifactJson,
  publishCccPlanningControllerArtifact, publishCccPlanningVerdictObjections, runCccPlanningStageRole,
  type CccPlanningPromptDeps, type CccPlanningStageArtifact } from "./shared.js";
import { cccPlanningInputsContain, currentCccPlanningArtifact, validateCccPlanningSpecArtifacts, withCccPlanningStage } from "./spec.js";

export type CccPlanningBackStageDeps = CccPlanningPromptDeps & Readonly<{
  admissionFacts(ctx: CccPlanningStageContext): Promise<CccPlanningAdmissionFacts>;
  resolveTarget(ctx: CccPlanningStageContext): Promise<Readonly<{ targetRoot: string; taskExecutable?: string; nodeExecutable?: string }>>;
  prepareVerifier?: typeof prepareCccPlanningVerifier;
  runOracleGate?: typeof runCccPlanningOracleGate;
  preparationCompile(ctx: CccPlanningStageContext, reviewed: CccPlanningSpecReadyV1["reviewed"]): Promise<CccPlanningSpecReadyV1["preparationCompile"]>;
}>;
export type CccPlanningVerifierAudit = Readonly<{ schema: "ccc-planning.verifier-audit.v1"; verdict: "pass";
  verifierBundle: CccPlanningArtifactRef; oracleSuiteHash: string; verifierBaseline: CccPlanningSpecReadyV1["verifierBaseline"];
  oracleReview: CccPlanningArtifactRef; observations: CccPlanningArtifactRef }>;
type VerifierRepair = Readonly<{ schema: "ccc-planning.verifier-repair.v1"; verdict: "repair"; failure: string;
  verifierBundle: CccPlanningArtifactRef; claim: CccPlanningRepairClaim }>;

export function readCccPlanningVerifierAudit(values: readonly CccPlanningStageArtifact[], bundle: CccPlanningStageArtifact): CccPlanningStageArtifact | undefined {
  return values.filter((v) => v.record.envelope.kind === "verifier_audit" && v.record.envelope.status === "complete")
    .sort((a, b) => b.record.envelope.publishedAt.localeCompare(a.record.envelope.publishedAt)).find((v) => {
      const audit = parseCccPlanningArtifactJson<CccPlanningVerifierAudit>(v);
      return audit.verdict === "pass" && audit.verifierBundle.artifactKey === bundle.record.key
        && audit.verifierBundle.digest === bundle.record.envelope.outputDigest && cccPlanningInputsContain(v, [cccPlanningArtifactRef(bundle)]);
    });
}

async function resumeVerifierRepair(ctx: CccPlanningStageContext, deps: CccPlanningBackStageDeps,
  receiptArtifact: CccPlanningStageArtifact): Promise<void> {
  const receipt = parseCccPlanningArtifactJson<VerifierRepair>(receiptArtifact);
  const receiptRef = cccPlanningArtifactRef(receiptArtifact);
  const kinds = { "spec-author": ["requirement_map", "final_prd", "technical_annex"],
    "execution-planner": ["task_plan", "routing_plan"], "verifier-author": ["verifier_bundle"] } as const;
  for (const roleId of ["spec-author", "execution-planner", "verifier-author"] as const) {
    const lineage = receipt.claim.lineages.find((l) => l.roleId === roleId && l.kind === "author-repair");
    if (!lineage) continue;
    const values = await listCccPlanningStageArtifacts(ctx);
    if (kinds[roleId].every((kind) => values.some((v) => v.record.envelope.kind === kind && v.record.envelope.producer.roleId === roleId
      && v.record.envelope.status === "complete" && cccPlanningInputsContain(v, [receiptRef])))) continue;
    const packet = ["original_request", "acceptance_cases", "requirement_map", "final_prd", "technical_annex", "task_plan", "routing_plan", "verifier_bundle"] as const;
    const inputs = [receiptRef, ...packet.map((kind) => cccPlanningArtifactRef(currentCccPlanningArtifact(values, kind))),
      ...values.filter((v) => v.record.envelope.kind === "objection").map(cccPlanningArtifactRef)];
    await runCccPlanningStageRole(withCccPlanningStage(ctx, "repair"), deps, { roleId, inputs, lineageId: lineage.lineageId });
  }
}

/** FNXC:CccPlanningVerifier 2026-10-16-09:26: Models submit JSON only. The controller checks G4 before review spend, materializes a disposable B0, executes G5, and seals the auditor's exact observations. Native receipts resume author repairs without a second scheduler. */
export function createCccPlanningVerifierStage(deps: CccPlanningBackStageDeps, reviewClaim?: CccPlanningRepairClaim): CccPlanningStageFn {
  return async (stageCtx) => {
    const ctx = withCccPlanningStage(stageCtx, "verifier");
    // FNXC:CccPlanningCancellation 2026-10-16-11:25: The processor owns preparation and oracle children until their native exit; abort also fences later probes and passing publication.
    const onSpawn: NonNullable<Parameters<typeof runCccPlanningOracleGate>[0]["onSpawn"]> = (child) => {
      const unregister = ctx.descendants.register({ id: `${ctx.run.runId}:verifier:${child.pid ?? "spawn"}`,
        cancel: async () => { child.kill("SIGTERM"); await child.waitExit(); } });
      void child.waitExit().then(() => unregister(), () => unregister(false));
    };
    for (let iteration = 0; iteration <= 4; iteration++) {
      ctx.signal.throwIfAborted();
      let values = await listCccPlanningStageArtifacts(ctx);
      let base = [...validateCccPlanningSpecArtifacts(values), ...validateCccPlanningPlanArtifacts(values)];
      if (!values.some((v) => v.record.envelope.kind === "verifier_bundle" && v.record.envelope.producer.roleId === "verifier-author")) {
        await runCccPlanningStageRole(ctx, deps, { roleId: "verifier-author", inputs: base.map(cccPlanningArtifactRef) });
        values = await listCccPlanningStageArtifacts(ctx);
      }
      let bundleArtifact = currentCccPlanningArtifact(values, "verifier_bundle", "verifier-author");
      let previous = readCccPlanningVerifierAudit(values, bundleArtifact);
      if (previous && cccPlanningInputsContain(previous, base.map(cccPlanningArtifactRef))) return { kind: "committed", artifactKeys: [bundleArtifact.record.key, previous.record.key] };
      const status = await ctx.ledger.inspectCccPlanningRun(ctx.run.runId);
      const pending = values.find((v) => v.record.envelope.kind === "verifier_audit" && v.record.envelope.contentSchema === "ccc-planning.verifier-repair.v1"
        && parseCccPlanningArtifactJson<VerifierRepair>(v).claim.chunkOrdinal === status.counters.repairChunksUsed);
      let claim = reviewClaim;
      if (pending && status.counters.repairEpochState === "open") {
        claim = parseCccPlanningArtifactJson<VerifierRepair>(pending).claim;
        await resumeVerifierRepair(ctx, deps, pending);
        values = await listCccPlanningStageArtifacts(ctx);
        base = [...validateCccPlanningSpecArtifacts(values), ...validateCccPlanningPlanArtifacts(values)];
        bundleArtifact = currentCccPlanningArtifact(values, "verifier_bundle", "verifier-author");
      }
      const bundle = parseCccPlanningArtifactJson<CccPlanningVerifierBundleV1>(bundleArtifact);
      if (validateCccPlanningVerifierBundleV1(bundle).length) return { kind: "rejected", code: "CCC_PLANNING_GRAPH_INADMISSIBLE" };
      try {
        const draft = await inspectCccPlanningDraft(ctx, deps);
        if (draft.diagnostics.length) return { kind: "rejected", code: draft.diagnostics[0]!.code };
      } catch (error) {
        if (error instanceof CccPlanningRefusal && ["CCC_PLANNING_GRAPH_INADMISSIBLE", "CCC_PLANNING_REVIEWED_BYTES_DRIFT"].includes(error.code)) return { kind: "rejected", code: error.code };
        throw error;
      }
      const inputs = base.map(cccPlanningArtifactRef);
      previous = readCccPlanningVerifierAudit(values, bundleArtifact);
      if (previous && cccPlanningInputsContain(previous, inputs)) return { kind: "committed", artifactKeys: [bundleArtifact.record.key, previous.record.key] };
      const target = await deps.resolveTarget(ctx);
      const facts = await deps.admissionFacts(ctx);
      if (target.targetRoot !== facts.targetRepository.path) throw new CccPlanningRefusal("CCC_PLANNING_REVIEWED_BYTES_DRIFT", "verifier target differs from admitted repository");
      ctx.signal.throwIfAborted();
      const prepared = await (deps.prepareVerifier ?? prepareCccPlanningVerifier)({ ...target, b0: facts.targetRepository.baseCommit,
        verifierBundle: bundle, signal: ctx.signal, onSpawn });
      let failure = "CCC_PLANNING_ORACLE_SETUP_FAILURE";
      let auditorRejected = false;
      let auditInputs = [...inputs, cccPlanningArtifactRef(bundleArtifact)];
      try {
        ctx.signal.throwIfAborted();
        const oracle = await (deps.runOracleGate ?? runCccPlanningOracleGate)({ verifierBundle: bundle, controls: bundle.controls,
          b0Snapshot: prepared.b0Snapshot, signal: ctx.signal, onSpawn });
        ctx.signal.throwIfAborted();
        if (oracle.kind === "blocked") return oracle;
        const observation = await publishCccPlanningControllerArtifact(ctx, { kind: "oracle_observation",
          slot: `g5${cccPlanningSha256(canonicalCccPrdJson(auditInputs)).slice(0, 17)}`, contentSchema: "ccc-planning.oracle-observation.v1",
          content: { type: "json", value: oracle }, inputs: auditInputs, status: oracle.kind === "pass" ? "complete" : "refused" });
        if (oracle.kind === "rejected") failure = oracle.code;
        else {
          if (oracle.oracleSuiteHash !== cccPlanningSha256(canonicalCccPrdJson(bundle))) throw new CccPlanningRefusal("CCC_PLANNING_REVIEWED_BYTES_DRIFT", "G5 hash does not bind the exact submitted verifier");
          auditInputs = [...auditInputs, observation];
          const replay = values.find((v) => v.record.envelope.kind === "oracle_review" && cccPlanningInputsContain(v, auditInputs));
          if (replay) assertCccPlanningArtifactInputs(replay, auditInputs);
          const lineage = claim?.lineages.find((l) => l.roleId === "verifier-auditor" && l.kind === "review-node");
          const result = replay ? { submitted: [replay], verdict: parseCccPlanningArtifactJson<CccReviewVerdict>(replay) }
            : await runCccPlanningStageRole(ctx, deps, { roleId: "verifier-auditor", inputs: auditInputs, ...(lineage ? { lineageId: lineage.lineageId } : {}) });
          const review = currentCccPlanningArtifact(result.submitted, "oracle_review", "verifier-auditor");
          if (!result.verdict || canonicalCccPrdJson(result.verdict) !== canonicalCccPrdJson(parseCccPlanningArtifactJson(review)))
            throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_ENVELOPE_INVALID", "verifier auditor returned no matching native verdict");
          await publishCccPlanningVerdictObjections(ctx, result.verdict, "verifier-auditor", bundleArtifact, [...auditInputs, cccPlanningArtifactRef(review)]);
          if (result.verdict.verdict === "accept" && !result.verdict.findings.some((f) => f.severity === "blocking")) {
            ctx.signal.throwIfAborted();
            const audit: CccPlanningVerifierAudit = { schema: "ccc-planning.verifier-audit.v1", verdict: "pass", verifierBundle: cccPlanningArtifactRef(bundleArtifact),
              oracleSuiteHash: oracle.oracleSuiteHash, verifierBaseline: prepared.verifierBaseline, oracleReview: cccPlanningArtifactRef(review), observations: observation };
            const ref = await publishCccPlanningControllerArtifact(ctx, { kind: "verifier_audit", slot: `a${cccPlanningSha256(canonicalCccPrdJson(auditInputs)).slice(0, 19)}`,
              contentSchema: audit.schema, content: { type: "json", value: audit }, inputs: [...auditInputs, cccPlanningArtifactRef(review)] });
            return { kind: "committed", artifactKeys: [bundleArtifact.record.key, ref.artifactKey, observation.artifactKey, review.record.key] };
          }
          failure = "CCC_PLANNING_REVIEW_REJECTED"; auditorRejected = true;
        }
      } finally { await prepared.dispose(); }
      ctx.signal.throwIfAborted();
      try {
        const next = await ctx.ledger.claimCccPlanningRepairChunk({ runId: ctx.run.runId, source: "planning-rejection",
          candidateDigest: cccPlanningSha256(canonicalCccPrdJson({ inputs: auditInputs, failure })),
          repairAuthors: auditorRejected ? ["spec-author", "execution-planner", "verifier-author"] : ["verifier-author"], reReviewers: ["verifier-auditor"], fence: ctx.fence });
        const receipt: VerifierRepair = { schema: "ccc-planning.verifier-repair.v1", verdict: "repair", failure, verifierBundle: cccPlanningArtifactRef(bundleArtifact), claim: next };
        await publishCccPlanningControllerArtifact(ctx, { kind: "verifier_audit", slot: `repair${next.chunkOrdinal}`, contentSchema: receipt.schema,
          content: { type: "json", value: receipt }, inputs: [...auditInputs, ...values.filter((v) => v.record.envelope.kind === "objection").map(cccPlanningArtifactRef)] });
      } catch (error) {
        if (!(error instanceof CccPlanningRefusal)) throw error;
        if (error.code === "CCC_PLANNING_PLANNING_FIT_INSUFFICIENT") return { kind: "blocked", state: "budget_exhausted", code: error.code };
        if (["CCC_PLANNING_REPAIR_EXHAUSTED", "CCC_PLANNING_DISPATCH_CAP", "CCC_PLANNING_REPAIR_EPOCH_CLOSED"].includes(error.code)) return { kind: "rejected", code: failure };
        throw error;
      }
    }
    return { kind: "rejected", code: "CCC_PLANNING_REPAIR_EXHAUSTED" };
  };
}
