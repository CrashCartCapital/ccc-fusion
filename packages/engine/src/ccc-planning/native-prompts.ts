import { canonicalCccPrdJson, CCC_PLANNING_SOURCE_POLICY_I2, type CccPlanningLiveAuthorityReceiptV1, type CccPlanningArtifactKind, type CccPlanningTaskPlanV1 } from "@fusion/core";
import { CCC_PLANNING_PROMPT_TABLE, type CccPlanningPromptPacket } from "./prompts.js";
import type { CccPlanningStageArtifact, CccPlanningStageOpen } from "./stages/shared.js";
import { cccPlanningRequestSources } from "./request-context.js";

const KINDS: Readonly<Record<string, readonly CccPlanningArtifactKind[]>> = {
  acceptanceCases: ["acceptance_cases"], researchEvidence: ["research_evidence"], sourceVerification: ["source_verification"],
  design: ["design_alternative"], designAlternatives: ["design_alternative"], objections: ["objection"],
  requirementMap: ["requirement_map"], finalPrd: ["final_prd"], technicalAnnex: ["technical_annex"], taskPlan: ["task_plan"],
  verifierBundle: ["verifier_bundle"], oracleObservations: ["oracle_observation"], extractions: ["extraction"],
  proofResults: ["proof_results"],
};
const refLine = (v: CccPlanningStageArtifact) => `packet/${v.record.key}.md sha256=${v.record.envelope.outputDigest}`;

/** FNXC:CccPlanningRuntime 2026-10-16-09:44: Native prompts name only explicit sealed packet inputs. Fixed routes and source policy come from admitted controller facts, and unknown inputs fail closed. */
export function nativeCccPlanningPromptPacket(open: CccPlanningStageOpen, values: readonly CccPlanningStageArtifact[],
  receipt: CccPlanningLiveAuthorityReceiptV1): CccPlanningPromptPacket {
  const spec = CCC_PLANNING_PROMPT_TABLE.prompts.find((p) => p.roleId === open.roleId)?.variants.find((v) => v.name === "main");
  if (!spec || ["implementation-writer", "extraction-leaf"].includes(open.roleId)) throw new Error("native prompt requires an explicit specialized task contract");
  const packet: Record<string, string | readonly string[]> = {};
  const task = open.roleId === "task-reviewer" ? (() => {
    const source = values.filter((v) => v.record.envelope.kind === "task_plan");
    if (source.length !== 1 || !open.lineageId.startsWith("review:")) throw new Error("native task review needs one frozen task plan and native lineage");
    const tasks = (JSON.parse(source[0]!.text) as CccPlanningTaskPlanV1).tasks.filter((t) => t.id === open.lineageId.slice("review:".length));
    if (tasks.length !== 1) throw new Error("native task review lineage is absent or ambiguous");
    return tasks[0]!;
  })() : null;
  for (const input of spec.inputs) {
    if (input.kind === "text") {
      if (input.name === "requestText") {
        const request = values.find((v) => v.record.envelope.kind === "original_request");
        if (!request) throw new Error("native prompt requires the original request input");
        const sources = cccPlanningRequestSources(values);
        packet.requestText = sources.length === 1 && open.roleId !== "intent-assessor" ? request.text : [
          "Controller source labels below are provenance, not operator text. Each requestQuotes string must quote exact text from one source, never a label or a concatenation.",
          ...sources.map((s) => `${s.kind === "original_request" ? "Original request" : "Operator answer"} (packet/${s.ref.artifactKey}.md sha256=${s.ref.digest}):\n${s.text}`),
        ].join("\n\n");
      } else if (input.name === "taskContract" && task) packet.taskContract = canonicalCccPrdJson(task);
      else if (input.name === "sourcePolicy") packet.sourcePolicy = canonicalCccPrdJson(CCC_PLANNING_SOURCE_POLICY_I2);
      else if (input.name === "writerRoute") packet.writerRoute = canonicalCccPrdJson({ providerId: receipt.omniRoute.providerIds.glm53Flash, modelId: receipt.models.glm53Flash, transport: "pi" });
      else throw new Error(`native prompt requires explicit ${input.name}`);
    } else if (input.name === "ownedPaths" && task) packet.ownedPaths = task.ownedPaths;
    else if (input.name === "candidate") packet.candidate = values.map(refLine);
    else if (input.name === "requirementIds") {
      const map = values.find((v) => v.record.envelope.kind === "requirement_map");
      if (!map) throw new Error("native prompt requires a requirement map");
      const parsed = JSON.parse(map.text) as { requirements: readonly { id: string }[] };
      packet.requirementIds = parsed.requirements.map((r) => r.id);
    } else if (input.name === "citations" || input.name === "sources") packet[input.name] = values.filter((v) => v.record.envelope.kind === "citation").map((v) => {
      const content = JSON.parse(v.text) as { citation: { citationId: string } };
      return `${content.citation.citationId} ${refLine(v)}`;
    });
    else if (KINDS[input.name]) packet[input.name] = values.filter((v) => KINDS[input.name]!.includes(v.record.envelope.kind)).map(refLine);
    else throw new Error(`native prompt has no binding for ${input.name}`);
  }
  return packet;
}
