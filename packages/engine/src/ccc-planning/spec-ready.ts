import { canonicalCccPrdJson, computeCccPlanningClosureDigest, CccPlanningRefusal, validateCccPlanningSpecReadyV1,
  validateCccPlanningAdjudicationV1, isCccPlanningArtifactProvenanceAllowed, type CccPlanningProvenanceArtifact, type CccPlanningAdjudicationV1, type CccPlanningArtifactRef,
  type CccPlanningRunCustody, type CccPlanningSpecReadyV1 } from "@fusion/core";
import type { CccPlanningArtifactPort } from "./ports.js";
import { assertCccPlanningBaselinePaths } from "./verifier-baseline-recipe.js";

type SpecReadyInput = Omit<CccPlanningSpecReadyV1, "schema" | "closureDigest" | "campaignAdmission" | "repositoryMutation">;
export type CccPlanningSpecReadyReadPort = Pick<CccPlanningArtifactPort, "readCccPlanningArtifact" | "resolveCccPlanningInputClosure">;
function drift(detail: string): never { throw new CccPlanningRefusal("CCC_PLANNING_REVIEWED_BYTES_DRIFT", detail); }
function freeze<T>(value: T): T {
  if (value && typeof value === "object") { for (const child of Object.values(value)) freeze(child); Object.freeze(value); }
  return value;
}
function refs(value: CccPlanningSpecReadyV1): readonly CccPlanningArtifactRef[] {
  return [...Object.values(value.reviewed), ...value.gates.flatMap((gate) => gate.evidence)];
}

/** FNXC:CccPlanningSpecReady 2026-10-16-09:20: Spec-ready seals exactly the reviewed closure; admission stays pending and no implementation/review capacity is reserved. */
export function assembleCccPlanningSpecReady(input: SpecReadyInput): CccPlanningSpecReadyV1 {
  const value: CccPlanningSpecReadyV1 = JSON.parse(canonicalCccPrdJson({ ...input,
    schema: "ccc-planning.spec-ready.v1", closureDigest: computeCccPlanningClosureDigest(input.closure),
    campaignAdmission: "pending", repositoryMutation: "none" }));
  const problems = validateCccPlanningSpecReadyV1(value);
  if (problems.length) drift(problems.join("; "));
  const closure = new Map(value.closure.map((ref) => [ref.artifactKey, ref.digest]));
  if (value.closure.length !== closure.size) drift("the sealed closure contains duplicate keys");
  for (const ref of refs(value)) if (closure.get(ref.artifactKey) !== ref.digest) drift(`reviewed or gate input ${ref.artifactKey} is outside the sealed closure`);
  const gateNames = new Set(value.gates.map((gate) => gate.gate));
  if (["G0", "G1", "G2", "G3", "G4", "G5"].some((gate) => !gateNames.has(gate as CccPlanningSpecReadyV1["gates"][number]["gate"]))) drift("spec-ready requires every G0–G5 pass");
  if (value.gates.some((gate) => gate.evidence.length === 0)) drift("a gate with no evidence cannot seal spec-ready");
  if (value.verifierBaseline.parent !== value.target.admittedBase) drift("B1 recipe parent differs from admitted B0");
  assertCccPlanningBaselinePaths(value.verifierBaseline.files);
  if (value.verifierBaseline.files.some((file) => /^(?:src|bin)(?:\/|$)/iu.test(file.path))) drift("verifier closure overlaps writer paths");
  if (value.spend.planningCallsIssued > value.spend.planningAllocation) drift("planning spend exceeds its allocation");
  return freeze(value);
}

/** Read the native immutable documents and recompute each gate's transitive closure, rather than trusting caller hashes. */
export async function verifyCccPlanningSpecReadyClosure(i: Readonly<{ run: CccPlanningRunCustody;
  value: CccPlanningSpecReadyV1; artifacts: CccPlanningSpecReadyReadPort }>): Promise<CccPlanningSpecReadyV1> {
  if (i.value.closureDigest !== computeCccPlanningClosureDigest(i.value.closure)) drift("the recorded closure digest does not match its refs");
  const value = assembleCccPlanningSpecReady(i.value);
  if (value.runId !== i.run.runId || value.runRevision !== i.run.revision || value.target.projectId !== i.run.projectId
    || value.mode !== i.run.mode) drift("spec-ready belongs to another run, revision, project or mode");
  const expectedKinds = { originalRequest: ["original_request"], acceptanceCases: ["acceptance_cases"], requirementMap: ["requirement_map"],
    finalPrd: ["final_prd"], technicalAnnex: ["technical_annex"], taskPlan: ["task_plan"], routingPlan: ["routing_plan"],
    verifierBundle: ["verifier_bundle"], oracleAudit: ["verifier_audit", "oracle_review", "oracle_observation"], finalAdjudication: ["adjudication"] };
  const loaded = new Map<string, CccPlanningProvenanceArtifact>();
  for (const ref of value.closure) {
    const artifact = await i.artifacts.readCccPlanningArtifact(i.run.planningTaskId, ref.artifactKey, { expectedDigest: ref.digest });
    if (!artifact || artifact.record.envelope.outputDigest !== ref.digest) drift(`missing or changed closure artifact ${ref.artifactKey}`);
    loaded.set(ref.artifactKey, artifact);
  }
  for (const ref of refs(value)) {
    const artifact = loaded.get(ref.artifactKey);
    if (!artifact || !isCccPlanningArtifactProvenanceAllowed({ run: i.run, value: artifact, artifacts: loaded, usage: "current-input" }))
      drift(`stale or invalid current reviewed input ${ref.artifactKey}`);
  }
  for (const ref of value.closure) {
    const artifact = loaded.get(ref.artifactKey)!;
    if (!isCccPlanningArtifactProvenanceAllowed({ run: i.run, value: artifact, artifacts: loaded, usage: "closure" }))
      drift(`stale or invalid closure artifact ${ref.artifactKey}`);
    for (const [name, reviewed] of Object.entries(value.reviewed)) {
      if (reviewed.artifactKey !== ref.artifactKey) continue;
      if (artifact.record.envelope.status !== "complete" || !expectedKinds[name as keyof typeof expectedKinds].includes(artifact.record.envelope.kind))
        drift(`${name} does not name its complete reviewed artifact kind`);
      if (name === "finalAdjudication") {
        let adjudication: CccPlanningAdjudicationV1;
        try { adjudication = JSON.parse(artifact.text); } catch { return drift("final adjudication is not JSON"); }
        if (validateCccPlanningAdjudicationV1(adjudication).length || adjudication.verdict !== "approve"
          || canonicalCccPrdJson(adjudication.approved) !== canonicalCccPrdJson({ finalPrd: value.reviewed.finalPrd,
            technicalAnnex: value.reviewed.technicalAnnex, taskPlan: value.reviewed.taskPlan })) drift("final adjudication does not approve the exact reviewed specification");
      }
    }
  }
  const current = await i.artifacts.resolveCccPlanningInputClosure(i.run.planningTaskId, refs(value));
  if (computeCccPlanningClosureDigest(current) !== value.closureDigest) drift("the current reviewed closure differs from spec-ready");
  for (const gate of value.gates) {
    const inputs = await i.artifacts.resolveCccPlanningInputClosure(i.run.planningTaskId, gate.evidence);
    if (computeCccPlanningClosureDigest(inputs) !== gate.inputClosureDigest) drift(`${gate.gate} evidence closure changed`);
  }
  return value;
}

export async function readCccPlanningSpecReady(i: Readonly<{ run: CccPlanningRunCustody; specReady: CccPlanningArtifactRef;
  artifacts: CccPlanningSpecReadyReadPort }>): Promise<CccPlanningSpecReadyV1> {
  const artifact = await i.artifacts.readCccPlanningArtifact(i.run.planningTaskId, i.specReady.artifactKey, { expectedDigest: i.specReady.digest });
  if (!artifact || artifact.record.envelope.kind !== "spec_ready" || artifact.record.envelope.status !== "complete"
    || artifact.record.envelope.runId !== i.run.runId || artifact.record.envelope.runRevision !== i.run.revision) drift("spec-ready artifact is absent, incomplete or foreign");
  let value: CccPlanningSpecReadyV1;
  try { value = JSON.parse(artifact.text) as CccPlanningSpecReadyV1; } catch { return drift("spec-ready is not JSON"); }
  if (value.closureDigest !== computeCccPlanningClosureDigest(value.closure)) drift("the recorded closure digest does not match its refs");
  return verifyCccPlanningSpecReadyClosure({ run: i.run, value, artifacts: i.artifacts });
}
