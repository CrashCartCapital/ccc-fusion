import { describe, expect, it } from "vitest";
import {
  CCC_CAMPAIGN_EXECUTION_BUNDLE_MEMBER_SET_SCHEMA_VERSION,
  CCC_CAMPAIGN_EXECUTION_BUNDLE_MEMBER_SCHEMA_VERSION,
  CCC_CAMPAIGN_EXECUTION_BUNDLE_SCHEMA_VERSION,
  createCccCampaignExecutionBundle,
  parseCccCampaignExecutionBundle,
  type CccCampaignExecutionBundleInput,
} from "../ccc-campaign/execution-bundle.js";

const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);
const HASH_C = "c".repeat(64);
const HASH_D = "d".repeat(64);
const HASH_E = "e".repeat(64);
const HASH_F = "f".repeat(64);

function bundleInput(): CccCampaignExecutionBundleInput {
  return {
    projectId: "project-bundle",
    importId: "ccc-prd-import-bundle",
    campaignId: "CAMPAIGN-BUNDLE",
    idempotencyKey: "bundle-idempotency-key",
    workflowId: "ccc-prd-import-bundle--WF-BUNDLE",
    workItemId: "ccc-prd-import-bundle--WORK-BUNDLE",
    workflowIrHash: HASH_A,
    packetHash: HASH_B,
    sidecarHash: HASH_C,
    bundleHash: HASH_D,
    manifestHash: HASH_E,
    executionPolicySha256: HASH_F,
    targetRepository: "/tmp/ccc-bundle-target",
    targetBase: "1".repeat(40),
    members: [
      {
        ordinal: 0,
        nativeTaskId: "native-task-a",
        semanticTaskId: "TSK-A",
        actionId: "ACTION-A",
        actionTarget: "provider://campaign/task-a",
        providerId: "provider-a",
        modelId: "model-a",
        transport: "pi",
        routeSha256: HASH_A,
        bindingHash: HASH_C,
        taskDeadlineAt: "2026-08-12T20:30:00.000Z",
      },
      {
        ordinal: 1,
        nativeTaskId: "native-task-b",
        semanticTaskId: "TSK-B",
        actionId: "ACTION-B",
        actionTarget: "provider://campaign/task-b",
        providerId: "provider-b",
        modelId: "model-b",
        transport: "cli",
        routeSha256: HASH_B,
        bindingHash: HASH_D,
        taskDeadlineAt: "2026-08-12T21:00:00.000Z",
      },
      {
        ordinal: 2,
        nativeTaskId: "native-task-c",
        semanticTaskId: "TSK-C",
        actionId: "ACTION-C",
        actionTarget: "provider://campaign/task-c",
        providerId: "provider-a",
        modelId: "model-a",
        transport: "pi",
        routeSha256: HASH_E,
        bindingHash: HASH_F,
        taskDeadlineAt: "2026-08-12T20:45:00.000Z",
      },
    ],
  };
}

function serialized(value: unknown): Record<string, unknown> {
  return JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
}

describe("CCC campaign execution bundle confirmation digest", () => {
  it("seals one confirmation digest over the complete member set in ordinal order", () => {
    const input = bundleInput();
    const forward = createCccCampaignExecutionBundle(input);
    const reverse = createCccCampaignExecutionBundle({
      ...input,
      members: [...input.members].reverse(),
    });

    expect(reverse).toEqual(forward);
    expect(forward.schemaVersion).toBe(CCC_CAMPAIGN_EXECUTION_BUNDLE_SCHEMA_VERSION);
    expect(forward.bundleId)
      .toBe(`ccc-execution-bundle-${forward.confirmationDigest}`);
    expect(forward.confirmationDigest).toMatch(/^[0-9a-f]{64}$/u);
    expect(forward.memberSetHash).toMatch(/^[0-9a-f]{64}$/u);
    expect(forward.members.map(({ ordinal }) => ordinal)).toEqual([0, 1, 2]);
    expect(forward.members.map(({ memberDigest }) => memberDigest))
      .toSatisfy((digests: string[]) => digests.every((digest) => /^[0-9a-f]{64}$/u.test(digest)));
    expect(parseCccCampaignExecutionBundle(serialized(forward))).toEqual(forward);
  });

  it("covers import, workflow, execution policy, and every member route in the confirmation digest", () => {
    const original = createCccCampaignExecutionBundle(bundleInput());
    const drifts: Partial<CccCampaignExecutionBundleInput>[] = [
      { importId: "ccc-prd-import-other" },
      { workflowId: "ccc-prd-import-bundle--WF-OTHER" },
      { workflowIrHash: HASH_F },
      { executionPolicySha256: HASH_A },
      { manifestHash: HASH_F },
    ];
    for (const drift of drifts) {
      const drifted = createCccCampaignExecutionBundle({
        ...bundleInput(),
        ...drift,
      });
      expect(drifted.confirmationDigest).not.toBe(original.confirmationDigest);
    }
    const routeDrift = createCccCampaignExecutionBundle({
      ...bundleInput(),
      members: bundleInput().members.map((member) => member.ordinal === 2
        ? { ...member, routeSha256: HASH_A }
        : member),
    });
    expect(routeDrift.confirmationDigest).not.toBe(original.confirmationDigest);
    expect(routeDrift.memberSetHash).not.toBe(original.memberSetHash);
  });

  it("derives bundle expiry from the latest member deadline at the schema level", () => {
    const bundle = createCccCampaignExecutionBundle(bundleInput());
    expect(bundle.bundleExpiresAt).toBe("2026-08-12T21:00:00.000Z");

    const extended = createCccCampaignExecutionBundle({
      ...bundleInput(),
      members: bundleInput().members.map((member) => member.ordinal === 0
        ? { ...member, taskDeadlineAt: "2026-08-12T22:15:00.000Z" }
        : member),
    });
    expect(extended.bundleExpiresAt).toBe("2026-08-12T22:15:00.000Z");

    const lied = serialized(bundle);
    lied.bundleExpiresAt = "2026-08-12T20:45:00.000Z";
    expect(() => parseCccCampaignExecutionBundle(lied))
      .toThrow(/latest member deadline/i);
  });

  it("refuses-digest-over-partial-member-set: a digest computed over a subset must not validate", () => {
    const input = bundleInput();
    const subset = createCccCampaignExecutionBundle({
      ...input,
      members: input.members.slice(0, 2),
    });
    const complete = serialized(createCccCampaignExecutionBundle(input));

    const subsetDigestOverCompleteSet = {
      ...complete,
      confirmationDigest: subset.confirmationDigest,
      memberSetHash: subset.memberSetHash,
    };
    expect(() => parseCccCampaignExecutionBundle(subsetDigestOverCompleteSet))
      .toThrow(/complete member set|confirmation digest/i);

    const droppedMemberWithCompleteDigest = {
      ...complete,
      members: (complete.members as unknown[]).slice(0, 2),
    };
    expect(() => parseCccCampaignExecutionBundle(droppedMemberWithCompleteDigest))
      .toThrow(/complete member set|confirmation digest|contiguous/i);
  });

  it("refuses-mismatched-member-digest: member content diverging from the covered digest refuses", () => {
    const input = bundleInput();
    const bundle = serialized(createCccCampaignExecutionBundle(input));

    const staleMemberDigest = serialized(bundle);
    (staleMemberDigest.members as Record<string, unknown>[])[1]!.routeSha256 = HASH_F;
    expect(() => parseCccCampaignExecutionBundle(staleMemberDigest))
      .toThrow(/member digest/i);

    const selfConsistentMemberDrift = serialized(createCccCampaignExecutionBundle({
      ...input,
      members: input.members.map((member) => member.ordinal === 1
        ? { ...member, providerId: "provider-c" }
        : member),
    }));
    const mixed = {
      ...bundle,
      members: selfConsistentMemberDrift.members,
    };
    expect(() => parseCccCampaignExecutionBundle(mixed))
      .toThrow(/confirmation digest/i);
  });

  it("refuses-unknown-bundle-keys: strict closed-set key validation on bundle and members", () => {
    const bundle = serialized(createCccCampaignExecutionBundle(bundleInput()));

    const unknownBundleKey = { ...bundle, operatorNote: "trust me" };
    expect(() => parseCccCampaignExecutionBundle(unknownBundleKey))
      .toThrow(/fields must be exactly/i);

    const unknownMemberKey = serialized(bundle);
    (unknownMemberKey.members as Record<string, unknown>[])[0]!.routePreference = "fast";
    expect(() => parseCccCampaignExecutionBundle(unknownMemberKey))
      .toThrow(/fields must be exactly/i);

    expect([
      CCC_CAMPAIGN_EXECUTION_BUNDLE_SCHEMA_VERSION,
      CCC_CAMPAIGN_EXECUTION_BUNDLE_MEMBER_SCHEMA_VERSION,
      CCC_CAMPAIGN_EXECUTION_BUNDLE_MEMBER_SET_SCHEMA_VERSION,
    ]).toEqual([
      "ccc-campaign.execution-bundle.v1",
      "ccc-campaign.execution-bundle-member.v1",
      "ccc-campaign.execution-bundle-member-set.v1",
    ]);
  });

  it("refuses ambiguous member sets: duplicates, gaps, and empty sets", () => {
    const input = bundleInput();
    expect(() => createCccCampaignExecutionBundle({
      ...input,
      members: input.members.map((member) => ({ ...member, ordinal: 0 })),
    })).toThrow(/ordinal/i);
    expect(() => createCccCampaignExecutionBundle({
      ...input,
      members: input.members.map((member) => ({ ...member, ordinal: member.ordinal + 1 })),
    })).toThrow(/ordinal/i);
    expect(() => createCccCampaignExecutionBundle({
      ...input,
      members: input.members.map((member) => ({ ...member, nativeTaskId: "native-task-a" })),
    })).toThrow(/incomplete or ambiguous/i);
    expect(() => createCccCampaignExecutionBundle({ ...input, members: [] }))
      .toThrow(/at least one sealed member/i);
  });
});
