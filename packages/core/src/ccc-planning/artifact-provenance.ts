import { createHash } from "node:crypto";
import type { CccPlanningLiveAuthorityReceiptV1 } from "./authority.js";
import type { CccPlanningArtifactEnvelopeV1, CccPlanningArtifactRef } from "./artifacts.js";
import { cccPlanningDecisionId, cccPlanningPolicyDigest } from "./policy.js";
import { validateCccPlanningDecisionRequestV1, type CccPlanningDecisionRequestV1 } from "./schemas.js";
import type { CccPlanningRunCustody } from "./types.js";

export type CccPlanningProvenanceArtifact = Readonly<{
  record: Readonly<{ key: string; envelope: CccPlanningArtifactEnvelopeV1 }>; text: string;
}>;
export type CccPlanningNativeTechnicalProof = Readonly<{
  schema: "ccc-planning.native-technical-proof.v1"; runId: string; authority: CccPlanningArtifactRef;
  runtimeDistManifestSha256: string; policyDigest: string; grantDigest: string; targetRepository: string; admittedBase: string;
}>;
type Context = Readonly<{ run: CccPlanningRunCustody; value: CccPlanningProvenanceArtifact;
  artifacts: ReadonlyMap<string, CccPlanningProvenanceArtifact> }>;
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const json = (value: CccPlanningProvenanceArtifact) => JSON.parse(value.text) as Record<string, unknown>;
function validBytes(run: CccPlanningRunCustody, value: CccPlanningProvenanceArtifact): boolean {
  const e = value.record.envelope;
  return e.artifactKey === value.record.key && e.runId === run.runId && Number.isSafeInteger(e.runRevision)
    && e.runRevision >= 1 && e.runRevision <= run.revision && sha(value.text) === e.outputDigest
    && (e.status === "complete" || e.kind === "design_alternative" && e.status === "infeasible");
}
function exact(artifacts: Context["artifacts"], ref: CccPlanningArtifactRef): CccPlanningProvenanceArtifact | undefined {
  const value = artifacts.get(ref.artifactKey);
  return value?.record.envelope.outputDigest === ref.digest && sha(value.text) === ref.digest ? value : undefined;
}
function admission(value: CccPlanningProvenanceArtifact): boolean {
  const e = value.record.envelope;
  return e.runRevision === 1 && e.stageId === "admission" && e.status === "complete"
    && ["original_request", "admission_grant", "authority_receipt"].includes(e.kind)
    && e.producer.kind === "controller" && e.producer.roleId === "controller";
}

/** FNXC:CccPlanningRevision 2026-10-16-10:20: Only the original native qualification survives an answer, bound to the immutable authority/runtime/policy/grant/target/base. This is the shared technical-proof predicate for core and engine. */
export function isCccPlanningInheritedTechnicalProof({ run, value, artifacts }: Context): boolean {
  try {
    const e = value.record.envelope;
    if (!validBytes(run, value) || run.revision <= 1 || e.runRevision !== 1 || e.stageId !== "preflight" || e.status !== "complete"
      || e.producer.kind !== "controller" || e.producer.roleId !== "controller"
      || !["tool_fidelity_receipt", "confinement_qualification"].includes(e.kind)
      || e.policy.toolPolicyVersion !== "ccc-planning.native-preflight.v1" || e.policy.toolPolicyDigest !== cccPlanningPolicyDigest()) return false;
    const content = json(value) as { nativeTechnicalProof?: CccPlanningNativeTechnicalProof; schema?: string; passed?: boolean; preflightSpent?: number;
      lineages?: readonly { lineageId: string; results: readonly { passed: boolean }[] }[] };
    const b = content.nativeTechnicalProof;
    if (!b || b.schema !== "ccc-planning.native-technical-proof.v1" || b.runId !== run.runId || b.grantDigest !== run.grantDigest
      || b.runtimeDistManifestSha256 !== run.runtimeDistManifestSha256 || b.policyDigest !== cccPlanningPolicyDigest()) return false;
    if (e.kind === "tool_fidelity_receipt" && (content.schema !== "ccc-tool-fidelity.v1" || content.passed !== true || content.preflightSpent !== 9
      || content.lineages?.length !== 3 || ["writer", "critic", "researcher"].some((role) => {
        const matches = content.lineages!.filter((l) => l.lineageId === `preflight:${role}`);
        return matches.length !== 1 || matches[0]!.results.length !== 3 || matches[0]!.results.some((r) => r.passed !== true);
      }))) return false;
    if (e.kind === "confinement_qualification" && content.schema !== "ccc-planning.native-confinement-qualification.v1") return false;
    const authority = exact(artifacts, b.authority);
    if (!authority || !validBytes(run, authority) || !admission(authority) || authority.record.envelope.kind !== "authority_receipt") return false;
    const receipt = json(authority) as unknown as CccPlanningLiveAuthorityReceiptV1;
    return receipt.schema === "ccc-planning.live-authority-receipt.v1" && receipt.project.projectId === run.projectId
      && receipt.mode === run.mode && receipt.budgetProfile === run.budgetProfile
      && receipt.runtime.distManifestSha256 === run.runtimeDistManifestSha256 && receipt.target.repositoryRealpath === b.targetRepository
      && receipt.target.baseCommit === b.admittedBase;
  } catch { return false; }
}

function answeredQuestion({ run, value, artifacts }: Context): CccPlanningProvenanceArtifact | null {
  const e = value.record.envelope;
  if (!validBytes(run, value) || e.status !== "complete" || e.kind !== "operator_answer" || e.stageId !== "operator"
    || e.runRevision <= 1 || e.producer.kind !== "operator" || e.producer.roleId !== "operator" || e.inputs.length !== 1
    || e.fence.kind !== "operator" || e.fence.runRevision !== e.runRevision || !Number.isSafeInteger(e.fence.controlSeq)
    || e.fence.controlSeq < 1 || e.producer.instanceId !== `operator:${e.fence.controlSeq}`) return null;
  const a = json(value);
  if (Object.keys(a).length !== 4 || a.schema !== "ccc-planning.operator-answer.v1"
    || typeof a.actor !== "string" || !a.actor.trim() || typeof a.answer !== "string" || !a.answer.length) return null;
  const question = exact(artifacts, e.inputs[0]!);
  if (!question || !validBytes(run, question)) return null;
  const q = question.record.envelope;
  if (q.kind !== "decision_request" || q.stageId !== "intent" || q.status !== "complete" || q.runRevision !== e.runRevision - 1
    || q.producer.kind !== "model" || q.producer.roleId !== "intent-assessor") return null;
  const content = json(question) as unknown as CccPlanningDecisionRequestV1;
  if (validateCccPlanningDecisionRequestV1(content).length
    || content.context.some((ref) => !q.inputs.some((input) => input.artifactKey === ref.artifactKey && input.digest === ref.digest))
    || a.decisionId !== cccPlanningDecisionId({ revision: q.runRevision, questionDigest: q.outputDigest })) return null;
  return question;
}

/** FNXC:CccPlanningRevision 2026-10-16-10:20: Historical questions and their exact input ancestors are evidence of answered decisions, never current planning roots. Callers validate roots as current-input and their transitive graph as closure. */
export function isCccPlanningArtifactProvenanceAllowed(input: Context & Readonly<{ usage: "current-input" | "closure" }>): boolean {
  try {
    const { run, value, artifacts } = input; const e = value.record.envelope;
    if (!validBytes(run, value)) return false;
    // Validate operator answers even at the current revision; kind alone grants no provenance.
    if (e.kind === "operator_answer") return answeredQuestion(input) !== null;
    if (e.runRevision === run.revision || admission(value) || isCccPlanningInheritedTechnicalProof(input)) return true;
    if (input.usage !== "closure") return false;
    const visited = new Set<string>();
    const visit = (entry: CccPlanningProvenanceArtifact, revision: number): boolean => {
      if (visited.has(entry.record.key)) return false;
      visited.add(entry.record.key);
      if (!validBytes(run, entry) || entry.record.envelope.runRevision > revision) return false;
      if (entry.record.key === value.record.key) return entry.record.envelope.outputDigest === e.outputDigest;
      return entry.record.envelope.inputs.some((ref) => {
        const child = exact(artifacts, ref);
        return !!child && visit(child, entry.record.envelope.runRevision);
      });
    };
    for (const answer of artifacts.values()) {
      visited.clear();
      const question = answeredQuestion({ run, value: answer, artifacts });
      if (question && visit(question, question.record.envelope.runRevision)) return true;
    }
    return false;
  } catch { return false; }
}
