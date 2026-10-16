import { createHash } from "node:crypto";
import { mkdir, realpath, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { decodeCccPlanningArtifactKey, isCccPlanningArtifactProvenanceAllowed, type CccPlanningArtifactRef, type CccPlanningRoleId, type CccPlanningRunCustody } from "@fusion/core";
import { loadNativeCccPlanningProvenance } from "./native-technical-proof.js";
import type { CccPlanningArtifactPort } from "./ports.js";
/* FNXC:CccPlanningSessionFactory 2026-10-16-09:04: D37 copies only exact input refs, with no list-all or closure expansion. Independent designers never see the other design, even when their caller accidentally includes its published ref. */
export async function createCccPlanningPacketDirectory(input: Readonly<{
  run: CccPlanningRunCustody;
  roleId: CccPlanningRoleId;
  inputs: readonly CccPlanningArtifactRef[];
  destination: string;
  artifacts: Pick<CccPlanningArtifactPort, "readCccPlanningArtifact">;
}>): Promise<string> {
  if (!isAbsolute(input.destination))
    throw new TypeError("packet destination must be absolute");
  const texts = new Map<string, string>();
  const roots: NonNullable<Awaited<ReturnType<CccPlanningArtifactPort["readCccPlanningArtifact"]>>>[] = [];
  for (const ref of input.inputs) {
    const slot = decodeCccPlanningArtifactKey(ref.artifactKey);
    if (!slot || slot.runRevision > input.run.revision || texts.has(ref.artifactKey) || !/^[a-f0-9]{64}$/u.test(ref.digest))
      throw new Error("CCC_PLANNING_PACKET_REFUSED: invalid or duplicate input ref");
    const artifact = await input.artifacts.readCccPlanningArtifact(input.run.planningTaskId, ref.artifactKey, { expectedDigest: ref.digest });
    const envelope = artifact?.record.envelope;
    if (!artifact || envelope?.runId !== input.run.runId || envelope.runRevision !== slot.runRevision)
      throw new Error("CCC_PLANNING_PACKET_REFUSED: input run mismatch");
    if ((input.roleId === "designer-a" || input.roleId === "designer-b") && slot.stageId === "design" && envelope.producer.roleId !== input.roleId)
      throw new Error("CCC_PLANNING_PACKET_REFUSED: independent designer received another design");
    const digest = createHash("sha256").update(artifact.text, "utf8").digest("hex");
    if (digest !== ref.digest || envelope.outputDigest !== ref.digest)
      throw new Error("CCC_PLANNING_PACKET_REFUSED: input digest mismatch");
    texts.set(ref.artifactKey, artifact.text);
    roots.push(artifact);
  }
  const provenance = await loadNativeCccPlanningProvenance({ run: input.run, artifacts: input.artifacts, values: roots });
  for (const value of roots) if (!isCccPlanningArtifactProvenanceAllowed({ run: input.run, value, artifacts: provenance, usage: "current-input" }))
    throw new Error("CCC_PLANNING_PACKET_REFUSED: input provenance is stale or invalid");
  await mkdir(input.destination, { mode: 0o700 });
  for (const [key, text] of [...texts].sort(([a], [b]) => a < b ? -1 : 1))
    await writeFile(join(input.destination, `${key}.md`), text, { flag: "wx", mode: 0o400 });
  return realpath(input.destination);
}
