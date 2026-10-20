import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createNativeCccPlanningRoleResolver } from "../ccc-planning/native-publication.js";
import { CCC_PLANNING_PROMPT_CONTENT_EXAMPLES } from "../ccc-planning/roles.js";
import type { CccPlanningArtifactPort } from "../ccc-planning/ports.js";
import type { CccPlanningStageArtifact } from "../ccc-planning/stages/shared.js";
import type { CccPlanningSessionOpen, CccPlanningSessionPublicationContext } from "../ccc-planning/session-factory.js";
const open = { roleId: "verifier-author", stageId: "verifier", lineageId: "verifier:verifier-author", nodeAttemptOrdinal: 1,
  run: { planningTaskId: "FN-1", runId: "ccc-plan:0123456789abcdef01234567", revision: 1 }, inputs: [],
  fence: { workItemId: "item", leaseOwner: "owner", attempt: 1, runId: "ccc-plan:0123456789abcdef01234567" },
} as unknown as CccPlanningSessionOpen;
describe("native planning publication", () => {
  async function questionFixture() {
    const text = "Count words with a configurable case policy.";
    const ref = { artifactKey: "cccplan-r001-admission-request-v01", digest: createHash("sha256").update(text).digest("hex") };
    const input = { text, record: { key: ref.artifactKey, envelope: { runId: open.run.runId, runRevision: 1,
      outputDigest: ref.digest, kind: "original_request" } } } as CccPlanningStageArtifact;
    const questionOpen = { ...open, roleId: "intent-assessor", stageId: "intent", lineageId: "intent:intent-assessor", inputs: [ref] } as CccPlanningSessionOpen;
    const publish = vi.fn(async () => ({ key: "published", envelope: { outputDigest: "b".repeat(64) } }));
    const resolver = createNativeCccPlanningRoleResolver({ artifacts: { publishCccPlanningArtifact: publish,
      readCccPlanningArtifact: async () => input } as unknown as CccPlanningArtifactPort, promptFor: async () => "exact prompt" });
    const publication = await resolver(questionOpen);
    const context = { open: questionOpen, producer: { kind: "model", roleId: "intent-assessor", requestedModel: "glm/glm-5.3",
      resolvedModel: "glm/glm-5.3", instanceId: "actual-turn" }, binding: { toolsetDigest: "c".repeat(64) } } as CccPlanningSessionPublicationContext;
    const submit = (refs: typeof ref[]) => publication.publishSubmission({ kind: "decision_request", contentSchema: "ccc-planning.decision-request.v1",
      content: { type: "json", value: { schema: "ccc-planning.decision-request.v1", question: "Which case policy?", options: ["lowercase", "preserve"], context: refs } }, status: "complete" }, context);
    return { ref, publication, publish, submit };
  }
  it.each(["wrong digest", "unknown key"])("refuses decision context with %s before native publication", async (fault) => {
    const f = await questionFixture();
    const ref = fault === "wrong digest" ? { ...f.ref, digest: "0".repeat(64) } : { ...f.ref, artifactKey: "cccplan-r001-admission-other-v01" };
    await expect(f.submit([ref])).rejects.toThrow();
    expect(f.publish).not.toHaveBeenCalled();
  });
  it("accepts decision context only as an exact subset of sealed inputs", async () => {
    const f = await questionFixture();
    expect(f.publication.completionAlternatives).toEqual([{ acceptance_cases: 1 }, { decision_request: 1 }]);
    await expect(f.submit([f.ref])).resolves.toMatchObject({ artifactKey: "published" });
    await expect(f.submit([])).resolves.toMatchObject({ artifactKey: "published" });
    expect(f.publication.contentSchemas["ccc-planning.decision-request.v1"]!({ schema: "ccc-planning.decision-request.v1",
      question: "Which case policy?", options: [], context: [{ ...f.ref, digest: "0".repeat(64) }] })).not.toEqual([]);
  });
  it("binds verifier JSON submission to the actual terminal producer and native lease fence", async () => {
    const publish = vi.fn(async (i) => ({ key: "published", envelope: { outputDigest: "b".repeat(64) }, input: i }));
    const resolver = createNativeCccPlanningRoleResolver({ artifacts: { publishCccPlanningArtifact: publish } as unknown as CccPlanningArtifactPort,
      promptFor: async () => "exact prompt" });
    const publication = await resolver(open);
    expect(publication.allowedKinds).toEqual(["verifier_bundle"]);
    expect(publication.contentSchemas["ccc-planning.verifier-bundle.v1"]).toBeTypeOf("function");
    const context = { open, producer: { kind: "model", roleId: "verifier-author", resolvedModel: "glm/glm-5.3", requestedModel: "glm/glm-5.3", instanceId: "actual-turn" },
      binding: { promptVersion: "unused", toolsetDigest: "c".repeat(64) } } as unknown as CccPlanningSessionPublicationContext;
    await publication.publishSubmission({ kind: "verifier_bundle", contentSchema: "ccc-planning.verifier-bundle.v1", content: { type: "json", value: CCC_PLANNING_PROMPT_CONTENT_EXAMPLES["ccc-planning.verifier-bundle.v1"] }, status: "complete" }, context);
    expect(publish).toHaveBeenCalledWith(expect.objectContaining({ producer: context.producer, inputs: [],
      fence: expect.objectContaining({ kind: "work_item_lease", workItemId: "item", leaseOwner: "owner", attempt: 1 }) }));
  });
  it("refuses a valid but wrong schema for an allowed artifact kind before native publication", async () => {
    const publish = vi.fn();
    const resolver = createNativeCccPlanningRoleResolver({ artifacts: { publishCccPlanningArtifact: publish } as unknown as CccPlanningArtifactPort,
      promptFor: async () => "exact prompt" });
    const publication = await resolver(open);
    await expect(publication.publishSubmission({ kind: "verifier_bundle", contentSchema: "ccc-planning.acceptance-cases.v1", content: { type: "json", value: {} }, status: "complete" },
      { open } as CccPlanningSessionPublicationContext)).rejects.toThrow();
    expect(publish).not.toHaveBeenCalled();
  });
});
