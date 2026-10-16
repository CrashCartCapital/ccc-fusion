import { describe, expect, it, vi } from "vitest";
import { createNativeCccPlanningRoleResolver } from "../ccc-planning/native-publication.js";
import { CCC_PLANNING_PROMPT_CONTENT_EXAMPLES } from "../ccc-planning/roles.js";
import type { CccPlanningArtifactPort } from "../ccc-planning/ports.js";
import type { CccPlanningSessionOpen, CccPlanningSessionPublicationContext } from "../ccc-planning/session-factory.js";
const open = { roleId: "verifier-author", stageId: "verifier", lineageId: "verifier:verifier-author", nodeAttemptOrdinal: 1,
  run: { planningTaskId: "FN-1", runId: "ccc-plan:0123456789abcdef01234567", revision: 1 }, inputs: [],
  fence: { workItemId: "item", leaseOwner: "owner", attempt: 1, runId: "ccc-plan:0123456789abcdef01234567" },
} as unknown as CccPlanningSessionOpen;
describe("native planning publication", () => {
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
