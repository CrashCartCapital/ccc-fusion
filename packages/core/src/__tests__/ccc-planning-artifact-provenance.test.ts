import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { canonicalCccPrdJson } from "../ccc-prd/contract.js";
import { computeCccPlanningEnvelopeIdentityDigest, encodeCccPlanningArtifactKey,
  type CccPlanningArtifactEnvelopeV1, type CccPlanningArtifactKind, type CccPlanningArtifactRef } from "../ccc-planning/artifacts.js";
import { isCccPlanningArtifactProvenanceAllowed, type CccPlanningProvenanceArtifact } from "../ccc-planning/artifact-provenance.js";
import { cccPlanningDecisionId } from "../ccc-planning/policy.js";
import type { CccPlanningRunCustody } from "../ccc-planning/types.js";
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const run = { runId: `ccc-plan:${"a".repeat(24)}`, projectId: "project", planningTaskId: "planning", revision: 3 } as CccPlanningRunCustody;
const ref = (v: CccPlanningProvenanceArtifact): CccPlanningArtifactRef => ({ artifactKey: v.record.key, digest: v.record.envelope.outputDigest });
function artifact(kind: CccPlanningArtifactKind, revision: number, value: unknown, inputs: readonly CccPlanningArtifactRef[] = []): CccPlanningProvenanceArtifact {
  const stageId = kind === "operator_answer" ? "operator" : "intent";
  const slot = kind.replaceAll("_", ""); const text = canonicalCccPrdJson(value);
  const key = encodeCccPlanningArtifactKey({ runRevision: revision, stageId, slot, version: 1 });
  const base = { schema: "ccc-planning.artifact-envelope.v1" as const, artifactKey: key, runId: run.runId, runRevision: revision,
    stageId, slot, version: 1, kind, contentType: "application/json" as const, contentSchema: `ccc-planning.${kind.replaceAll("_", "-")}.v1`, inputs,
    producer: kind === "operator_answer" ? { kind: "operator" as const, roleId: "operator" as const, instanceId: `operator:${revision}` }
      : { kind: "model" as const, roleId: "intent-assessor" as const, instanceId: `question:${revision}` },
    policy: { promptVersion: "none", promptDigest: "none", toolPolicyVersion: "none", toolPolicyDigest: "none" }, outputDigest: sha(text), status: "complete" as const };
  const envelope: CccPlanningArtifactEnvelopeV1 = { ...base, identityDigest: computeCccPlanningEnvelopeIdentityDigest(base), publishedAt: "2026-10-16T00:00:00Z",
    fence: kind === "operator_answer" ? { kind: "operator", runRevision: revision, controlSeq: revision }
      : { kind: "work_item_lease", workItemId: "work", runId: run.runId, leaseOwner: "owner", attempt: 1 } };
  return { text, record: { key, envelope } };
}
function fixture() {
  const historical = artifact("acceptance_cases", 1, { history: "context only" });
  const q1 = artifact("decision_request", 1, { schema: "ccc-planning.decision-request.v1", question: "Which output?", options: ["stdout"], context: [ref(historical)] }, [ref(historical)]);
  const a2 = artifact("operator_answer", 2, { schema: "ccc-planning.operator-answer.v1", actor: "operator", answer: "stdout",
    decisionId: cccPlanningDecisionId({ revision: 1, questionDigest: ref(q1).digest }) }, [ref(q1)]);
  const q2 = artifact("decision_request", 2, { schema: "ccc-planning.decision-request.v1", question: "Which text?", options: ["hello"], context: [ref(a2)] }, [ref(a2)]);
  const a3 = artifact("operator_answer", 3, { schema: "ccc-planning.operator-answer.v1", actor: "operator", answer: "hello",
    decisionId: cccPlanningDecisionId({ revision: 2, questionDigest: ref(q2).digest }) }, [ref(q2)]);
  const artifacts = new Map([historical, q1, a2, q2, a3].map((a) => [a.record.key, a]));
  return { artifacts, historical, q1, q2, a2, a3 };
}
describe("answer provenance separates current work from historical closure", () => {
  it("retains both answers through r3 and retains answered questions and ancestors only in closure", () => {
    const f = fixture();
    for (const value of [f.a2, f.a3]) expect(isCccPlanningArtifactProvenanceAllowed({ run, artifacts: f.artifacts, value, usage: "current-input" })).toBe(true);
    for (const value of [f.q1, f.q2, f.historical]) {
      expect(isCccPlanningArtifactProvenanceAllowed({ run, artifacts: f.artifacts, value, usage: "closure" })).toBe(true);
      expect(isCccPlanningArtifactProvenanceAllowed({ run, artifacts: f.artifacts, value, usage: "current-input" })).toBe(false);
    }
  });
  it("refuses an answer with valid bytes but no native operator fence", () => {
    const f = fixture();
    const value = { ...f.a2, record: { ...f.a2.record, envelope: { ...f.a2.record.envelope,
      fence: { kind: "admission" as const } } } };
    f.artifacts.set(value.record.key, value);
    expect(isCccPlanningArtifactProvenanceAllowed({ run, artifacts: f.artifacts, value, usage: "current-input" })).toBe(false);
  });
  it("refuses a correct answer kind with another decision id, tampered question bytes or no question input", () => {
    for (const change of ["decision", "bytes", "input"] as const) {
      const f = fixture(); let value = f.a2;
      if (change === "decision") value = artifact("operator_answer", 2, { ...JSON.parse(f.a2.text), decisionId: "ccc-plan-decision-r001-wrong" }, [ref(f.q1)]);
      if (change === "input") value = artifact("operator_answer", 2, JSON.parse(f.a2.text), []);
      if (change === "bytes") f.artifacts.set(f.q1.record.key, { ...f.q1, text: `${f.q1.text} ` });
      f.artifacts.set(value.record.key, value);
      expect(isCccPlanningArtifactProvenanceAllowed({ run, artifacts: f.artifacts, value, usage: "current-input" })).toBe(false);
    }
  });
  it("refuses unrelated old planning and unanswered question artifacts even as closure", () => {
    const f = fixture(); const value = artifact("decision_request", 1, { schema: "ccc-planning.decision-request.v1", question: "Unanswered?", options: [], context: [] });
    f.artifacts.set(value.record.key, value);
    expect(isCccPlanningArtifactProvenanceAllowed({ run, artifacts: f.artifacts, value, usage: "closure" })).toBe(false);
  });
});
