import { createHash } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCccPlanningPacketDirectory } from "../ccc-planning/packet-dir.js";
import { describe, expect, it } from "vitest";
import { canonicalCccPrdJson, cccPlanningPolicyDigest, cccPlanningDecisionId, computeCccPlanningClosureDigest, type CccPlanningArtifactRef, type CccPlanningRunCustody, type CccPlanningSpecReadyV1 } from "@fusion/core";
import { readCccPlanningStageArtifact, listCccPlanningStageArtifacts, type CccPlanningStageArtifact } from "../ccc-planning/stages/shared.js";
import { assembleCccPlanningSpecReady, verifyCccPlanningSpecReadyClosure } from "../ccc-planning/spec-ready.js";
import type { CccPlanningArtifactPort } from "../ccc-planning/ports.js";
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
function fixture() {
  const run = { runId: "ccc-plan:0123456789abcdef01234567", projectId: "p", planningTaskId: "FN-1", revision: 2,
    runtimeDistManifestSha256: sha("runtime"), grantDigest: sha("grant"), mode: "spec", budgetProfile: "standard" } as CccPlanningRunCustody;
  const records = new Map<string, CccPlanningStageArtifact>();
  function add(kind: string, stageId: string, revision: number, content: unknown, overrides: Record<string, unknown> = {}) {
    const text = canonicalCccPrdJson(content); const key = `cccplan-r00${revision}-${stageId}-${kind.replaceAll("_", "")}-v01`;
    const value = { text, record: { key, envelope: { artifactKey: key, kind, stageId, runRevision: revision, runId: run.runId,
      outputDigest: sha(text), status: "complete", producer: { kind: "controller", roleId: "controller" },
      policy: { toolPolicyVersion: "ccc-planning.native-preflight.v1", toolPolicyDigest: cccPlanningPolicyDigest() }, inputs: [], ...overrides } } } as unknown as CccPlanningStageArtifact;
    records.set(key, value); return { artifactKey: key, digest: sha(text) };
  }
  const authority = { schema: "ccc-planning.live-authority-receipt.v1", project: { projectId: "p" }, mode: "spec", budgetProfile: "standard",
    target: { repositoryRealpath: "/private/tmp/native-target", baseCommit: "b".repeat(40) }, runtime: { distManifestSha256: run.runtimeDistManifestSha256 } };
  const authorityRef = add("authority_receipt", "admission", 1, authority);
  const binding = { schema: "ccc-planning.native-technical-proof.v1", runId: run.runId, authority: authorityRef,
    runtimeDistManifestSha256: run.runtimeDistManifestSha256, policyDigest: cccPlanningPolicyDigest(), grantDigest: run.grantDigest,
    targetRepository: authority.target.repositoryRealpath, admittedBase: authority.target.baseCommit };
  const proof = add("tool_fidelity_receipt", "preflight", 1, { schema: "ccc-tool-fidelity.v1", piVersion: "0.81.1", passed: true,
    preflightSpent: 9, nativeTechnicalProof: binding, lineages: ["writer", "critic", "researcher"].map((role) => ({ lineageId: `preflight:${role}`, results: [{ passed: true }, { passed: true }, { passed: true }] })) }, { inputs: [authorityRef] });
  const artifacts = { readCccPlanningArtifact: async (_task: string, key: string) => records.get(key) ?? null,
    listCccPlanningArtifacts: async () => [...records.values()].map((r) => r.record),
    resolveCccPlanningInputClosure: async (_task: string, roots: readonly CccPlanningArtifactRef[]) => {
      const found = new Map<string, CccPlanningArtifactRef>();
      const visit = (ref: CccPlanningArtifactRef) => { if (found.has(ref.artifactKey)) return; found.set(ref.artifactKey, ref); for (const next of records.get(ref.artifactKey)!.record.envelope.inputs) visit(next); };
      for (const root of roots) visit(root); return [...found.values()].sort((a, b) => a.artifactKey.localeCompare(b.artifactKey));
    } } as unknown as CccPlanningArtifactPort;
  return { run, artifacts, proof, binding, records, add };
}
describe("native technical proof across operator answer revisions", () => {
  it("inherits the original runtime and authority bound C6 proof without rewriting its revision", async () => {
    const f = fixture(); const read = await readCccPlanningStageArtifact(f, f.proof);
    expect(read.record.envelope.runRevision).toBe(1);
    expect((await listCccPlanningStageArtifacts(f)).map((a) => a.record.key)).toContain(f.proof.artifactKey);
  });
  it("still rejects past model-derived material and a technical receipt bound to another runtime", async () => {
    const f = fixture(); const old = f.add("acceptance_cases", "intent", 1, { cases: [] });
    await expect(readCccPlanningStageArtifact(f, old)).rejects.toMatchObject({ code: "CCC_PLANNING_REVISION_STALE" });
    await expect(readCccPlanningStageArtifact({ ...f, run: { ...f.run, runtimeDistManifestSha256: sha("other") } }, f.proof)).rejects.toMatchObject({ code: "CCC_PLANNING_REVISION_STALE" });
  });
  function answeredQuestion(f: ReturnType<typeof fixture>) {
    const request = f.add("original_request", "admission", 1, "Print hello");
    const question = f.add("decision_request", "intent", 1, { schema: "ccc-planning.decision-request.v1", question: "Which output?", options: ["stdout", "file"], context: [] },
      { inputs: [request], producer: { kind: "model", roleId: "intent-assessor", instanceId: "question-turn", requestedModel: "glm/glm-5.3", resolvedModel: "glm/glm-5.3", routeReceiptDigest: sha("route") } });
    const answer = f.add("operator_answer", "operator", 2, { schema: "ccc-planning.operator-answer.v1", decisionId: cccPlanningDecisionId({ revision: 1, questionDigest: question.digest }), actor: "operator", answer: "stdout" },
      { inputs: [question], producer: { kind: "operator", roleId: "operator", instanceId: "operator:1" }, fence: { kind: "operator", runRevision: 2, controlSeq: 1 }, policy: { promptVersion: "none", promptDigest: "none", toolPolicyVersion: "none", toolPolicyDigest: "none" } });
    return { request, question, answer };
  }
  it("preserves a prior operator answer after another revision while refusing its old question as a current stage input", async () => {
    const f = fixture(); const { answer, question } = answeredQuestion(f);
    const current = { ...f, run: { ...f.run, revision: 3 } };
    expect((await readCccPlanningStageArtifact(current, answer)).record.envelope.producer.kind).toBe("operator");
    expect((await listCccPlanningStageArtifacts(current)).map((a) => a.record.key)).toContain(answer.artifactKey);
    await expect(readCccPlanningStageArtifact(current, question)).rejects.toMatchObject({ code: "CCC_PLANNING_REVISION_STALE" });
  });
  it("seals a prior operator answer without exposing its historical question as a packet input", async () => {
    const f = fixture(); const { answer, question } = answeredQuestion(f); const run = { ...f.run, revision: 3 };
    const root = await mkdtemp(join(tmpdir(), "ccc-native-provenance-packet-"));
    try {
      const packet = await createCccPlanningPacketDirectory({ run, roleId: "intent-assessor", inputs: [answer], artifacts: f.artifacts, destination: join(root, "packet") });
      expect(await readdir(packet)).toEqual([`${answer.artifactKey}.md`]);
      await expect(createCccPlanningPacketDirectory({ run, roleId: "intent-assessor", inputs: [question], artifacts: f.artifacts, destination: join(root, "refused") })).rejects.toThrow("input provenance");
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it("retains the exact historical answered question only as provenance in a current spec-ready closure", async () => {
    const f = fixture(); const { request, question, answer } = answeredQuestion(f);
    const kinds = { acceptanceCases: "acceptance_cases", requirementMap: "requirement_map", finalPrd: "final_prd", technicalAnnex: "technical_annex", taskPlan: "task_plan", routingPlan: "routing_plan", verifierBundle: "verifier_bundle", oracleAudit: "verifier_audit" };
    const reviewed = { originalRequest: request, ...Object.fromEntries(Object.entries(kinds).map(([name, kind]) => [name, f.add(kind, "review", 2, { fixture: name }, { inputs: name === "acceptanceCases" ? [request, answer] : [] })])) } as CccPlanningSpecReadyV1["reviewed"];
    reviewed.finalAdjudication = f.add("adjudication", "review", 2, { schema: "ccc-planning.adjudication.v1", epoch: 1, candidate: [reviewed.finalPrd], reviews: [reviewed.oracleAudit], objections: [], blockingFindings: 0, verdict: "approve", approved: { finalPrd: reviewed.finalPrd, technicalAnnex: reviewed.technicalAnnex, taskPlan: reviewed.taskPlan } });
    const roots = [...Object.values(reviewed), f.proof]; const closure = await f.artifacts.resolveCccPlanningInputClosure(f.run.planningTaskId, roots);
    const identity = { name: "Fixture", email: "fixture@example.invalid", date: "2026-10-16T00:00:00Z" };
    const value = assembleCccPlanningSpecReady({ runId: f.run.runId, runRevision: 2, mode: "spec", target: { projectId: f.run.projectId, repositoryPath: f.binding.targetRepository, admittedBase: f.binding.admittedBase },
      reviewed, closure, gates: (["G0", "G1", "G2", "G3", "G4", "G5"] as const).map((gate) => ({ gate, verdict: "pass" as const, evidence: roots, inputClosureDigest: computeCccPlanningClosureDigest(closure) })),
      verifierBaseline: { parent: f.binding.admittedBase, files: [{ path: "Taskfile.yml", mode: "100644", blobOid: "d".repeat(40), sha256: sha("Taskfile") }], treeOid: "a".repeat(40), author: identity, committer: identity, message: "Verifier", predictedCommitOid: "c".repeat(40) },
      preparationCompile: { targetKind: "disposable_clone", packetHash: sha("packet"), sidecarHash: sha("sidecar"), bundleHash: sha("bundle"), toolchainDigest: sha("toolchain"), diagnostics: [] }, graphAdmission: { graphDigest: sha("graph"), diagnostics: [] },
      spend: { planningCallsIssued: 10, planningAllocation: 1536, implementationReserved: 0, reviewProofReserved: 0 } });
    expect(value.closure).toContainEqual(question);
    await expect(verifyCccPlanningSpecReadyClosure({ run: f.run, value, artifacts: f.artifacts })).resolves.toEqual(value);
  });
});
