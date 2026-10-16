import { createHash } from "node:crypto";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";
import { canonicalCccPrdJson } from "../ccc-prd/contract.js";
import { computeCccPlanningClosureDigest, computeCccPlanningEnvelopeIdentityDigest, encodeCccPlanningArtifactKey,
  type CccPlanningArtifactEnvelopeV1, type CccPlanningArtifactKind, type CccPlanningArtifactRef } from "../ccc-planning/artifacts.js";
import type { CccPlanningRunCustody } from "../ccc-planning/types.js";
import type { DbTransaction } from "../postgres/data-layer.js";
import type { WorkflowWorkItem } from "../types.js";
import { applyCccPlanningCampaignOutcomeWithinTransaction } from "../task-store/ccc-planning-campaign-link-ops.js";
import { createCccPlanningNativeAcceptanceFixture, cccPlanningNativeAcceptanceProofRow } from "../__test-utils__/ccc-planning-native-acceptance-fixture.js";
import { cccPlanningNativeProofCertificateId, validateCccPlanningNativeAcceptance } from "../ccc-planning/native-acceptance.js";
import { validateCccPlanningSpecReadyV1, validateCccPlanningTaskPlanV1, validateCccPlanningVerifierBundleV1 } from "../ccc-planning/schemas.js";
import { decodeCccCampaignProofAttemptRow } from "../ccc-campaign/proof-attempt.js";
import { cccCampaignProofAttempts } from "../postgres/schema/ccc-campaign-proof-attempt.js";

const { transition } = vi.hoisted(() => ({ transition: vi.fn(async (_tx: unknown, input: { to: string }) => ({ state: input.to })) }));
vi.mock("../task-store/ccc-planning-ops.js", () => ({
  transitionCccPlanningRunStateWithin: transition, completeCccPlanningCancellationWithin: vi.fn(),
}));
const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const run: CccPlanningRunCustody = { kind: "planning", projectId: "project", runId: "ccc-plan:acceptance", planningTaskId: "planning",
  revision: 1, state: "building", mode: "build", budgetProfile: "standard", deadlineAt: "2026-10-18T00:00:00.000Z",
  grantDigest: sha("grant"), controlSeq: 0, importId: "import", runtimeDistManifestSha256: sha("runtime") };
type Document = { key: string; content: string; metadata: CccPlanningArtifactEnvelopeV1 };
function document(kind: CccPlanningArtifactKind, value: unknown, inputs: readonly CccPlanningArtifactRef[] = []): Document {
  const stageId = kind === "spec_ready" ? "specready" : "g8";
  const slot = kind.replaceAll("_", "");
  const key = encodeCccPlanningArtifactKey({ runRevision: 1, stageId, slot, version: 1 });
  const content = canonicalCccPrdJson(value);
  const base = { schema: "ccc-planning.artifact-envelope.v1" as const, artifactKey: key, runId: run.runId, runRevision: 1,
    stageId, slot, version: 1, kind, contentType: "application/json" as const, contentSchema: `ccc-planning.${kind.replaceAll("_", "-")}.v1`,
    inputs, producer: kind === "final_judgment" ? { kind: "model" as const, roleId: "final-judge" as const,
      instanceId: "judge", attemptRef: "judge-attempt", requestedModel: "minimax/MiniMax-M3" as const,
      resolvedModel: "minimax/MiniMax-M3", routeReceiptDigest: sha("route") }
      : { kind: "controller" as const, roleId: "controller" as const, instanceId: "controller" },
    policy: { promptVersion: "none", promptDigest: "none", toolPolicyVersion: "none", toolPolicyDigest: "none" },
    outputDigest: sha(content), status: "complete" as const };
  return { key, content, metadata: { ...base, identityDigest: computeCccPlanningEnvelopeIdentityDigest(base),
    fence: { kind: "campaign_work_item_lease", workItemId: "work", runId: "ccc-prd:import", leaseOwner: "owner", attempt: 1 },
    publishedAt: "2026-10-16T00:00:00.000Z" } };
}
const ref = (d: Document): CccPlanningArtifactRef => ({ artifactKey: d.key, digest: d.metadata.outputDigest });
function hashOnlyCertificate(): Document[] {
  const ready = document("spec_ready", {});
  const proof = document("proof_results", {});
  const judgment = document("final_judgment", { verdict: "accept", findings: [] });
  const closure = [ready, proof, judgment].map(ref).sort((a, b) => a.artifactKey.localeCompare(b.artifactKey));
  const content = { schema: "ccc-planning.proof-certificate.v1", projectId: run.projectId, runId: run.runId, runRevision: 1,
    importId: run.importId, campaignId: "campaign", nativeTaskId: "native", candidate: { commit: "a".repeat(40), tree: "b".repeat(40) },
    oracleSuiteHash: sha("oracle"), specReady: ref(ready), proofResults: ref(proof), finalJudgment: ref(judgment),
    modelRef: judgment.metadata.producer, closure, closureDigest: computeCccPlanningClosureDigest(closure) };
  return [ready, proof, judgment, document("proof_certificate", { ...content,
    proofCertificateId: `ccc-proof:${sha(canonicalCccPrdJson(content))}` }, closure)];
}
function transaction(documents: readonly Document[]): DbTransaction {
  const dialect = new PgDialect();
  const execute = vi.fn(async (query: Parameters<PgDialect["sqlToQuery"]>[0]) => {
    const text = dialect.sqlToQuery(query).sql;
    if (text.includes("project.task_documents")) return documents;
    if (text.includes("SELECT revision, state, control_request")) return [{ revision: run.revision, state: run.state, control_request: null }];
    if (text.includes("project.ccc_prd_import_entities")) return [{ semantic_task_id: "T1", native_task_id: "native" }];
    if (text.includes("project.ccc_prd_imports")) return [{ campaign_id: "campaign" }];
    return [];
  });
  const selected = { ...run, runtimeDistManifestSha256: run.runtimeDistManifestSha256 };
  const tx = { execute, select: () => ({ from: (table: unknown) => ({ where: () => table === cccCampaignProofAttempts ? Promise.resolve([])
    : ({ limit: () => ({ for: async () => [selected] }) }) }) }),
    transaction: async (callback: (t: DbTransaction) => Promise<unknown>) => callback(tx as unknown as DbTransaction) };
  return tx as unknown as DbTransaction;
}

describe("native planning acceptance at the durable campaign transition", () => {
  it("accepts the sealed current candidate with actual native-domain proofs and observed reviews", () => {
    const f = createCccPlanningNativeAcceptanceFixture();
    expect(validateCccPlanningSpecReadyV1(f.ready)).toEqual([]);
    expect(validateCccPlanningTaskPlanV1(JSON.parse(f.evidence.artifacts.get(f.reviewed.taskPlan.artifactKey)!.text))).toEqual([]);
    expect(validateCccPlanningVerifierBundleV1(JSON.parse(f.evidence.artifacts.get(f.reviewed.verifierBundle.artifactKey)!.text))).toEqual([]);
    expect(f.evidence.proofAttempts.map(cccPlanningNativeAcceptanceProofRow).map(decodeCccCampaignProofAttemptRow)).toEqual(f.evidence.proofAttempts);
    expect(validateCccPlanningNativeAcceptance(f.evidence)).toEqual(f.certificate);
  });
  it("rejects independently empty spec-ready/proof JSON and missing task review despite matching certificate hashes", () => {
    for (const options of [{ emptySpecReady: true }, { emptyProofResults: true }, { omitTaskReview: true }]) {
      const f = createCccPlanningNativeAcceptanceFixture(options);
      expect(validateCccPlanningNativeAcceptance(f.evidence)).toBeNull();
    }
  });
  it("requires one current spec-ready seal instead of selecting a convenient seal among conflicting current artifacts", () => {
    const f = createCccPlanningNativeAcceptanceFixture();
    f.add("spec_ready", "specready", "otherready", f.ready, Object.values(f.reviewed));
    expect(validateCccPlanningNativeAcceptance(f.evidence)).toBeNull();
  });
  it("requires the certificate closure to include the spec-ready body's actual reviewed and gate inputs", () => {
    const f = createCccPlanningNativeAcceptanceFixture({ unsealedSpecInputs: true });
    expect(validateCccPlanningNativeAcceptance(f.evidence)).toBeNull();
  });
  it("rejects candidate, oracle and judgment identity drift even after recomputing the certificate identity", () => {
    for (const field of ["candidate", "oracleSuiteHash", "modelRef", "runRevision", "importId", "campaignId"] as const) {
      const f = createCccPlanningNativeAcceptanceFixture();
      const c = { ...f.certificate, [field]: field === "candidate" ? { ...f.certificate.candidate, tree: "f".repeat(40) }
        : field === "oracleSuiteHash" ? sha("other-suite") : field === "modelRef" ? { ...f.certificate.modelRef, instanceId: "other-judge" }
          : field === "runRevision" ? 2 : "other-identity" };
      const text = canonicalCccPrdJson({ ...c, proofCertificateId: cccPlanningNativeProofCertificateId(c) });
      const artifacts = new Map(f.evidence.artifacts); const old = artifacts.get(f.certificateRef.artifactKey)!;
      const envelope = { ...old.record.envelope, outputDigest: sha(text) };
      artifacts.set(old.record.key, { text, record: { ...old.record, envelope: { ...envelope, identityDigest: computeCccPlanningEnvelopeIdentityDigest(envelope) } } });
      expect(validateCccPlanningNativeAcceptance({ ...f.evidence, artifacts }), field).toBeNull();
    }
  });
  it("accepts a later revision only with the actual answered-question chain in its sealed closure", () => {
    for (const revision of [2, 3]) {
      const f = createCccPlanningNativeAcceptanceFixture({ revision, answerProvenance: true });
      expect(validateCccPlanningNativeAcceptance(f.evidence)).toEqual(f.certificate);
    }
  });
  it("preserves exact original technical qualification after answering and refuses changed runtime or grant authority", () => {
    const f = createCccPlanningNativeAcceptanceFixture({ revision: 2, answerProvenance: true, inheritedTechnicalProof: true });
    expect(validateCccPlanningNativeAcceptance(f.evidence)).toEqual(f.certificate);
    for (const field of ["runtimeDistManifestSha256", "grantDigest"] as const) expect(validateCccPlanningNativeAcceptance({ ...f.evidence,
      run: { ...f.evidence.run, [field]: sha("drift") } })).toBeNull();
  });
  it("requires the actual settled proof rows, not only certificate/proof hashes", () => {
    const f = createCccPlanningNativeAcceptanceFixture();
    expect(validateCccPlanningNativeAcceptance({ ...f.evidence, proofAttempts: [] })).toBeNull();
    for (const field of ["state", "sourceTree", "campaignId", "taskId", "workItemAttempt", "targetRepository", "result"] as const) {
      const proofAttempts = f.evidence.proofAttempts.map((p) => ({ ...p, [field]: field === "state" ? "proved_failed" : field === "workItemAttempt" ? 2
        : field === "result" ? { ...p.result!, success: false } : "drifted" }));
      expect(validateCccPlanningNativeAcceptance({ ...f.evidence, proofAttempts }), field).toBeNull();
    }
  });
  it("refuses ambiguous native attempts for the same proof, candidate and campaign fence", () => {
    const f = createCccPlanningNativeAcceptanceFixture();
    const duplicate = { ...f.evidence.proofAttempts[0]!, attemptKey: `ccc-proof-attempt-${sha("duplicate")}`, definitionSha256: sha("other-definition") };
    expect(validateCccPlanningNativeAcceptance({ ...f.evidence, proofAttempts: [...f.evidence.proofAttempts, duplicate] })).toBeNull();
  });
  it("cannot borrow an answer outside the sealed closure to admit a historical question as current model input", () => {
    const f = createCccPlanningNativeAcceptanceFixture({ revision: 2, detachedAnswerProvenance: true });
    expect(validateCccPlanningNativeAcceptance(f.evidence)).toBeNull();
  });
  it("requires observed current task-review and final-judge native attempts", () => {
    const f = createCccPlanningNativeAcceptanceFixture();
    expect(validateCccPlanningNativeAcceptance({ ...f.evidence, reviewAttempts: [] })).toBeNull();
    for (const field of ["revision", "outcome", "lineageId", "turnKey", "effectiveRoute"] as const) {
      const reviewAttempts = f.evidence.reviewAttempts.map((a) => ({ ...a, [field]: field === "revision" ? 0 : field === "effectiveRoute"
        ? { effectiveModel: "other", omniRoute: { forged: true } } : "drifted" }));
      expect(validateCccPlanningNativeAcceptance({ ...f.evidence, reviewAttempts }), field).toBeNull();
    }
  });
  it("refuses a self-consistent certificate around empty spec/proof JSON and an unobserved accept judgment", async () => {
    transition.mockClear();
    const workItem = { id: "work", runId: "ccc-prd:import", attempt: 1, state: "succeeded", updatedAt: "2026-10-16T00:00:00.000Z" } as WorkflowWorkItem;
    const result = await applyCccPlanningCampaignOutcomeWithinTransaction(transaction(hashOnlyCertificate()), {
      projectId: run.projectId, before: workItem, workItem, fromState: "running", toState: "succeeded",
    });
    expect(result).toEqual({ kind: "mapped", runState: "failed" });
    expect(transition).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      to: "failed", stateCode: "CCC_PLANNING_FINAL_JUDGMENT_MISSING",
    }));
  });
});
