import { isCccPlanningInheritedTechnicalProof, type CccPlanningNativeTechnicalProof,
  type CccPlanningProvenanceArtifact, type CccPlanningRunCustody } from "@fusion/core";
import type { CccPlanningArtifactPort } from "./ports.js";
export type NativeCccPlanningTechnicalProof = CccPlanningNativeTechnicalProof;
type Input = Readonly<{ run: CccPlanningRunCustody; artifacts: Pick<CccPlanningArtifactPort, "readCccPlanningArtifact"> }>;

/** FNXC:CccPlanningRevision 2026-10-16-10:26: Resolve exact immutable dependencies for the shared pure provenance policy. Validation reads never add an ancestor to a model's explicit packet. */
export async function loadNativeCccPlanningProvenance(input: Input & Readonly<{ values: readonly CccPlanningProvenanceArtifact[] }>): Promise<ReadonlyMap<string, CccPlanningProvenanceArtifact>> {
  const values = new Map(input.values.map((value) => [value.record.key, value]));
  const queue = [...input.values];
  for (let index = 0; index < queue.length; index++) {
    for (const ref of queue[index]!.record.envelope.inputs) {
      if (values.has(ref.artifactKey)) continue;
      const value = await input.artifacts.readCccPlanningArtifact(input.run.planningTaskId, ref.artifactKey, { expectedDigest: ref.digest });
      if (value) { values.set(ref.artifactKey, value); queue.push(value); }
    }
  }
  return values;
}

/** Shared core policy owns every technical binding check; this adapter only loads actual bytes. */
export async function isNativeCccPlanningInheritedTechnicalProof(input: Input & Readonly<{ value: CccPlanningProvenanceArtifact }>): Promise<boolean> {
  return isCccPlanningInheritedTechnicalProof({ run: input.run, value: input.value,
    artifacts: await loadNativeCccPlanningProvenance({ ...input, values: [input.value] }) });
}
