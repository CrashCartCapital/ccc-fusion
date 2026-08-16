import { describe, expect, it } from "vitest";
import {
  createCccCampaignExecutionBundle,
  type CccCampaignExecutionBundle,
  type CccCampaignExecutionBundleInput,
} from "../ccc-campaign/execution-bundle.js";
import {
  claimCccCampaignExecutionBundle,
  createInMemoryCccCampaignExecutionBundleClaimStore,
  type CccCampaignExecutionBundleClaimStore,
  type CccCampaignExecutionBundleClaimStoreMember,
} from "../ccc-campaign/execution-bundle-claim.js";
import {
  describeCccCampaignExecutionBundle,
  type CccCampaignExecutionBundleStatusStore,
} from "../ccc-campaign/execution-bundle-status.js";
import {
  createInMemoryCccCampaignExecutionBundleCustodyStore,
  recordCccCampaignBundleMemberConsumed,
  type CccCampaignExecutionBundleCustodyStore,
} from "../ccc-campaign/execution-bundle-custody.js";

const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);
const HASH_C = "c".repeat(64);
const HASH_D = "d".repeat(64);
const HASH_E = "e".repeat(64);
const HASH_F = "f".repeat(64);

const FUTURE_A = "2099-08-12T20:30:00.000Z";
const FUTURE_B = "2099-08-12T21:00:00.000Z";
const FUTURE_C = "2099-08-12T21:30:00.000Z";

const TARGET_BASE = "1".repeat(40);

function bundleInput(): CccCampaignExecutionBundleInput {
  return {
    projectId: "project-bundle-status",
    importId: "ccc-prd-import-bundle-status",
    campaignId: "CAMPAIGN-BUNDLE-STATUS",
    idempotencyKey: "bundle-status-idempotency-key",
    workflowId: "ccc-prd-import-bundle-status--WF-STATUS",
    workItemId: "ccc-prd-import-bundle-status--WORK-STATUS",
    workflowIrHash: HASH_A,
    packetHash: HASH_B,
    sidecarHash: HASH_C,
    bundleHash: HASH_D,
    manifestHash: HASH_E,
    executionPolicySha256: HASH_F,
    targetRepository: "/tmp/ccc-bundle-status-target",
    targetBase: TARGET_BASE,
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
        taskDeadlineAt: FUTURE_A,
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
        taskDeadlineAt: FUTURE_B,
      },
      {
        ordinal: 2,
        nativeTaskId: "native-task-c",
        semanticTaskId: "TSK-C",
        actionId: "ACTION-C",
        actionTarget: "provider://campaign/task-c",
        providerId: "provider-c",
        modelId: "model-c",
        transport: "workflow",
        routeSha256: HASH_C,
        bindingHash: HASH_E,
        taskDeadlineAt: FUTURE_C,
      },
    ],
  };
}

function sealedBundle(): CccCampaignExecutionBundle {
  return createCccCampaignExecutionBundle(bundleInput());
}

function claimStoreFromBundle(
  bundle: CccCampaignExecutionBundle,
): CccCampaignExecutionBundleClaimStore {
  const liveMembers = new Map<string, CccCampaignExecutionBundleClaimStoreMember>();
  for (const member of bundle.members) {
    liveMembers.set(member.nativeTaskId, {
      baseTreeSha: bundle.targetBase,
      bindingHash: member.bindingHash,
      status: "unclaimed",
    });
  }
  return createInMemoryCccCampaignExecutionBundleClaimStore({
    initialMembers: liveMembers,
    bundleTargetBase: bundle.targetBase,
  });
}

function statusStoreFromBundle(
  bundle: CccCampaignExecutionBundle,
): CccCampaignExecutionBundleStatusStore {
  const liveMembers = new Map<string, CccCampaignExecutionBundleClaimStoreMember>();
  for (const member of bundle.members) {
    liveMembers.set(member.nativeTaskId, {
      baseTreeSha: bundle.targetBase,
      bindingHash: member.bindingHash,
      status: "unclaimed",
    });
  }
  return {
    readBundle: async (bundleId) => (bundleId === bundle.bundleId ? bundle : null),
    readMember: async (nativeTaskId) => {
      const live = liveMembers.get(nativeTaskId);
      return live ? { ...live } : null;
    },
  };
}

function custodyStoreFromBundle(
  bundle: CccCampaignExecutionBundle,
): CccCampaignExecutionBundleCustodyStore {
  const liveMembers = new Map<string, CccCampaignExecutionBundleClaimStoreMember>();
  for (const member of bundle.members) {
    liveMembers.set(member.nativeTaskId, {
      baseTreeSha: bundle.targetBase,
      bindingHash: member.bindingHash,
      status: "claimed",
      claimToken: "operator-token",
    });
  }
  return createInMemoryCccCampaignExecutionBundleCustodyStore({
    initialMembers: liveMembers,
    bundle,
  });
}

describe("CCC campaign execution bundle status surface", () => {
  it("surfaces exactly one confirmation digest for a claimed bundle, not per-member noise", async () => {
    const bundle = sealedBundle();
    const claimStore = claimStoreFromBundle(bundle);
    const claim = await claimCccCampaignExecutionBundle(claimStore, bundle, {
      claimToken: "operator-token",
      claimant: "operator-1",
    });
    if (claim.kind !== "claimed") throw new Error("claim failed");
    const store = statusStoreFromBundle(bundle);
    // Re-seed the status store with claimed state from the claim outcome.
    const claimedStore = {
      readBundle: store.readBundle,
      readMember: async (nativeTaskId: string) => {
        const member = bundle.members.find((m) => m.nativeTaskId === nativeTaskId);
        if (!member) return null;
        return {
          baseTreeSha: bundle.targetBase,
          bindingHash: member.bindingHash,
          status: "claimed" as const,
          claimToken: "operator-token",
        };
      },
    };
    const status = await describeCccCampaignExecutionBundle(claimedStore, bundle.bundleId);
    expect(status.kind).toBe("status");
    if (status.kind !== "status") throw new Error("unreachable");
    expect(status.bundleId).toBe(bundle.bundleId);
    expect(status.confirmationDigest).toBe(bundle.confirmationDigest);
    // ONE digest surfaced at bundle level; members carry NO digest fields.
    const memberKeys = Object.keys(status.members[0]!).sort();
    expect(memberKeys).not.toContain("confirmationDigest");
    expect(memberKeys).not.toContain("memberDigest");
    const serialized = JSON.stringify(status);
    expect(serialized.match(/confirmationDigest/g)?.length).toBe(
      1 + (serialized.match(/"kind":"status"/g)?.length ?? 0) * 0,
    );
    // bundle-level key appears exactly once as a value carrier
    const confirmationCarriers = [status].concat([] as never[]);
    expect(confirmationCarriers.filter((s) => "confirmationDigest" in s)).toHaveLength(1);
  });

  it("surfaces per-member custody with task ids for claimed / executing / done / refused", async () => {
    const bundle = sealedBundle();
    const store = {
      readBundle: async () => bundle,
      readMember: async (nativeTaskId: string) => {
        const member = bundle.members.find((m) => m.nativeTaskId === nativeTaskId);
        if (!member) return null;
        if (nativeTaskId === "native-task-a") {
          return {
            baseTreeSha: bundle.targetBase,
            bindingHash: member.bindingHash,
            status: "claimed" as const,
            claimToken: "operator-token",
          };
        }
        if (nativeTaskId === "native-task-b") {
          return {
            baseTreeSha: bundle.targetBase,
            bindingHash: member.bindingHash,
            status: "executing" as const,
            claimToken: "operator-token",
          };
        }
        if (nativeTaskId === "native-task-c") {
          return {
            baseTreeSha: bundle.targetBase,
            bindingHash: member.bindingHash,
            status: "refused" as const,
            claimToken: "operator-token",
            refusalReason: "member-digest-mismatch",
          };
        }
        return null;
      },
    };
    const status = await describeCccCampaignExecutionBundle(store, bundle.bundleId);
    if (status.kind !== "status") throw new Error("unreachable");
    expect(status.members).toHaveLength(3);
    const byNative = new Map(status.members.map((m) => [m.nativeTaskId, m]));
    expect(byNative.get("native-task-a")).toMatchObject({
      ordinal: 0,
      nativeTaskId: "native-task-a",
      semanticTaskId: "TSK-A",
      custody: "claimed",
    });
    expect(byNative.get("native-task-b")).toMatchObject({
      ordinal: 1,
      nativeTaskId: "native-task-b",
      semanticTaskId: "TSK-B",
      custody: "executing",
    });
    expect(byNative.get("native-task-c")).toMatchObject({
      ordinal: 2,
      nativeTaskId: "native-task-c",
      semanticTaskId: "TSK-C",
      custody: "refused",
      refusalReason: "member-digest-mismatch",
    });
    expect(status.summary).toEqual({
      total: 3,
      claimed: 1,
      executing: 1,
      done: 0,
      refused: 1,
      unclaimed: 0,
    });
  });

  it("refuses-status-unknown-bundle: typed refusal for an unknown bundle id", async () => {
    const bundle = sealedBundle();
    const store = statusStoreFromBundle(bundle);
    const status = await describeCccCampaignExecutionBundle(
      store,
      "ccc-execution-bundle-ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
    );
    expect(status.kind).toBe("refused");
    if (status.kind !== "refused") throw new Error("unreachable");
    expect(status.reason).toBe("unknown-bundle");
    expect(status.bundleId).toBe(
      "ccc-execution-bundle-ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff",
    );
  });
});

describe("CCC campaign execution bundle consumed custody across tasks", () => {
  it("consumed-custody-updates-member-only: task A done ⇒ member A done, member B untouched", async () => {
    const bundle = sealedBundle();
    const store = custodyStoreFromBundle(bundle);
    const memberA = bundle.members[0]!;
    const memberB = bundle.members[1]!;
    const result = await recordCccCampaignBundleMemberConsumed(store, bundle.bundleId, {
      nativeTaskId: memberA.nativeTaskId,
      memberDigest: memberA.memberDigest,
      claimToken: "operator-token",
      outcome: "done",
    });
    expect(result.kind).toBe("consumed");
    const custodyA = await store.readCustody(memberA.nativeTaskId);
    const custodyB = await store.readCustody(memberB.nativeTaskId);
    expect(custodyA?.status).toBe("done");
    expect(custodyB?.status).toBe("claimed");
    expect(custodyB?.consumedAt).toBeUndefined();
  });

  it("refuses-cross-member-drift: marking member B with member A's identity/digest refuses", async () => {
    const bundle = sealedBundle();
    const store = custodyStoreFromBundle(bundle);
    const memberA = bundle.members[0]!;
    const memberB = bundle.members[1]!;
    const before = await store.readCustody(memberB.nativeTaskId);
    const result = await recordCccCampaignBundleMemberConsumed(store, bundle.bundleId, {
      nativeTaskId: memberB.nativeTaskId,
      memberDigest: memberA.memberDigest,
      claimToken: "operator-token",
      outcome: "done",
    });
    expect(result.kind).toBe("refused");
    if (result.kind !== "refused") throw new Error("unreachable");
    expect(result.reason).toBe("member-digest-mismatch");
    const after = await store.readCustody(memberB.nativeTaskId);
    expect(after).toEqual(before);
  });

  it("consumption requires no re-confirmation and refuses unclaimed members", async () => {
    const bundle = sealedBundle();
    const store = custodyStoreFromBundle(bundle);
    const memberA = bundle.members[0]!;
    const memberB = bundle.members[1]!;
    const memberC = bundle.members[2]!;
    // memberA: claimed -> executing -> done, no confirmation input anywhere.
    const executing = await recordCccCampaignBundleMemberConsumed(store, bundle.bundleId, {
      nativeTaskId: memberA.nativeTaskId,
      memberDigest: memberA.memberDigest,
      claimToken: "operator-token",
      outcome: "executing",
    });
    expect(executing.kind).toBe("consumed");
    const done = await recordCccCampaignBundleMemberConsumed(store, bundle.bundleId, {
      nativeTaskId: memberA.nativeTaskId,
      memberDigest: memberA.memberDigest,
      claimToken: "operator-token",
      outcome: "done",
    });
    expect(done.kind).toBe("consumed");
    // memberB: straight to done (claimed -> done), also no re-confirmation.
    const direct = await recordCccCampaignBundleMemberConsumed(store, bundle.bundleId, {
      nativeTaskId: memberB.nativeTaskId,
      memberDigest: memberB.memberDigest,
      claimToken: "operator-token",
      outcome: "done",
    });
    expect(direct.kind).toBe("consumed");
    // wrong claim token refuses — custody is bound to the claiming operator.
    const wrongToken = await recordCccCampaignBundleMemberConsumed(store, bundle.bundleId, {
      nativeTaskId: memberC.nativeTaskId,
      memberDigest: memberC.memberDigest,
      claimToken: "not-the-operator",
      outcome: "done",
    });
    expect(wrongToken.kind).toBe("refused");
    if (wrongToken.kind !== "refused") throw new Error("unreachable");
    expect(wrongToken.reason).toBe("claim-token-mismatch");
    const custodyC = await store.readCustody(memberC.nativeTaskId);
    expect(custodyC?.status).toBe("claimed");
  });

  it("refuses consumption for a member not in the bundle and for unknown bundle ids", async () => {
    const bundle = sealedBundle();
    const store = custodyStoreFromBundle(bundle);
    const notInBundle = await recordCccCampaignBundleMemberConsumed(store, bundle.bundleId, {
      nativeTaskId: "native-task-not-in-bundle",
      memberDigest: bundle.members[0]!.memberDigest,
      claimToken: "operator-token",
      outcome: "done",
    });
    expect(notInBundle.kind).toBe("refused");
    if (notInBundle.kind !== "refused") throw new Error("unreachable");
    expect(notInBundle.reason).toBe("member-not-in-bundle");
    const unknownBundle = await recordCccCampaignBundleMemberConsumed(
      store,
      "ccc-execution-bundle-eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
      {
        nativeTaskId: bundle.members[0]!.nativeTaskId,
        memberDigest: bundle.members[0]!.memberDigest,
        claimToken: "operator-token",
        outcome: "done",
      },
    );
    expect(unknownBundle.kind).toBe("refused");
    if (unknownBundle.kind !== "refused") throw new Error("unreachable");
    expect(unknownBundle.reason).toBe("unknown-bundle");
    // nothing changed
    for (const member of bundle.members) {
      const custody = await store.readCustody(member.nativeTaskId);
      expect(custody?.status).toBe("claimed");
    }
  });

  it("terminal custody is final: done and refused members refuse further consumption", async () => {
    const bundle = sealedBundle();
    const store = custodyStoreFromBundle(bundle);
    const memberA = bundle.members[0]!;
    const memberB = bundle.members[1]!;
    await recordCccCampaignBundleMemberConsumed(store, bundle.bundleId, {
      nativeTaskId: memberA.nativeTaskId,
      memberDigest: memberA.memberDigest,
      claimToken: "operator-token",
      outcome: "done",
    });
    const reDone = await recordCccCampaignBundleMemberConsumed(store, bundle.bundleId, {
      nativeTaskId: memberA.nativeTaskId,
      memberDigest: memberA.memberDigest,
      claimToken: "operator-token",
      outcome: "refused",
    });
    expect(reDone.kind).toBe("refused");
    if (reDone.kind !== "refused") throw new Error("unreachable");
    expect(reDone.reason).toBe("member-already-consumed");
    expect((await store.readCustody(memberA.nativeTaskId))?.status).toBe("done");
    // refused member also terminal
    await recordCccCampaignBundleMemberConsumed(store, bundle.bundleId, {
      nativeTaskId: memberB.nativeTaskId,
      memberDigest: memberB.memberDigest,
      claimToken: "operator-token",
      outcome: "refused",
    });
    const reRefused = await recordCccCampaignBundleMemberConsumed(store, bundle.bundleId, {
      nativeTaskId: memberB.nativeTaskId,
      memberDigest: memberB.memberDigest,
      claimToken: "operator-token",
      outcome: "done",
    });
    expect(reRefused.kind).toBe("refused");
    if (reRefused.kind !== "refused") throw new Error("unreachable");
    expect(reRefused.reason).toBe("member-already-consumed");
    expect((await store.readCustody(memberB.nativeTaskId))?.status).toBe("refused");
  });
});
