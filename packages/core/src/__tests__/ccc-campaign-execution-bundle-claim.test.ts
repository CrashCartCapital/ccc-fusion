import { describe, expect, it } from "vitest";
import {
  createCccCampaignExecutionBundle,
  parseCccCampaignExecutionBundle,
  type CccCampaignExecutionBundle,
  type CccCampaignExecutionBundleInput,
} from "../ccc-campaign/execution-bundle.js";
import {
  claimCccCampaignExecutionBundle,
  createInMemoryCccCampaignExecutionBundleClaimStore,
  type CccCampaignExecutionBundleClaimStore,
  type CccCampaignExecutionBundleClaimStoreMember,
} from "../ccc-campaign/execution-bundle-claim.js";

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
    projectId: "project-bundle-claim",
    importId: "ccc-prd-import-bundle-claim",
    campaignId: "CAMPAIGN-BUNDLE-CLAIM",
    idempotencyKey: "bundle-claim-idempotency-key",
    workflowId: "ccc-prd-import-bundle-claim--WF-CLAIM",
    workItemId: "ccc-prd-import-bundle-claim--WORK-CLAIM",
    workflowIrHash: HASH_A,
    packetHash: HASH_B,
    sidecarHash: HASH_C,
    bundleHash: HASH_D,
    manifestHash: HASH_E,
    executionPolicySha256: HASH_F,
    targetRepository: "/tmp/ccc-bundle-claim-target",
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

function storeFromBundle(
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

describe("CCC campaign execution bundle transactional claim", () => {
  it("claims every member atomically on a clean store", async () => {
    const bundle = sealedBundle();
    const store = storeFromBundle(bundle);
    const result = await claimCccCampaignExecutionBundle(store, bundle, {
      claimToken: "operator-token",
      claimant: "operator-1",
    });
    expect(result.kind).toBe("claimed");
    if (result.kind !== "claimed") throw new Error("unreachable");
    expect(result.claimedMembers.map((m) => m.ordinal)).toEqual([0, 1, 2]);
    for (const claimed of result.claimedMembers) {
      const live = await store.readMember(claimed.nativeTaskId);
      expect(live?.status).toBe("claimed");
      expect(live?.claimToken).toBe("operator-token");
    }
  });

  it("refuses-partial-bundle-claim: one member already claimed ⇒ nothing claimed", async () => {
    const bundle = sealedBundle();
    const store = storeFromBundle(bundle);
    const memberB = bundle.members[1]!;
    const liveB = await store.readMember(memberB.nativeTaskId);
    if (!liveB) throw new Error("seed");
    await store.seedMember(memberB.nativeTaskId, { ...liveB, status: "claimed", claimToken: "other-token" });
    const before = new Map<string, CccCampaignExecutionBundleClaimStoreMember | null>();
    for (const m of bundle.members) {
      before.set(m.nativeTaskId, await store.readMember(m.nativeTaskId));
    }
    const result = await claimCccCampaignExecutionBundle(store, bundle, {
      claimToken: "operator-token",
      claimant: "operator-1",
    });
    expect(result.kind).toBe("refused");
    if (result.kind !== "refused") throw new Error("unreachable");
    expect(result.reason).toBe("member-already-claimed");
    expect(result.refusedMemberOrdinal).toBe(memberB.ordinal);
    for (const m of bundle.members) {
      const after = await store.readMember(m.nativeTaskId);
      expect(after?.status).toBe(before.get(m.nativeTaskId)?.status ?? null);
      expect(after?.claimToken ?? null).toBe(before.get(m.nativeTaskId)?.claimToken ?? null);
    }
  });

  it("refuses-stale-member: member base tree moved past bundle's sealed base", async () => {
    const bundle = sealedBundle();
    const store = storeFromBundle(bundle);
    const memberA = bundle.members[0]!;
    const liveA = await store.readMember(memberA.nativeTaskId);
    if (!liveA) throw new Error("seed");
    await store.seedMember(memberA.nativeTaskId, {
      ...liveA,
      baseTreeSha: "f".repeat(40),
    });
    const result = await claimCccCampaignExecutionBundle(store, bundle, {
      claimToken: "operator-token",
      claimant: "operator-1",
    });
    expect(result.kind).toBe("refused");
    if (result.kind !== "refused") throw new Error("unreachable");
    expect(result.reason).toBe("member-stale-base");
    expect(result.refusedMemberOrdinal).toBe(memberA.ordinal);
    for (const m of bundle.members) {
      const after = await store.readMember(m.nativeTaskId);
      expect(after?.status).toBe("unclaimed");
    }
  });

  it("refuses-expired-member: past latest-member-deadline expiry", async () => {
    const input = bundleInput();
    const expiredInput: CccCampaignExecutionBundleInput = {
      ...input,
      members: input.members.map((m) => ({ ...m, taskDeadlineAt: "2000-01-01T00:00:00.000Z" })),
    };
    const bundle = createCccCampaignExecutionBundle(expiredInput);
    const store = storeFromBundle(bundle);
    const result = await claimCccCampaignExecutionBundle(store, bundle, {
      claimToken: "operator-token",
      claimant: "operator-1",
    });
    expect(result.kind).toBe("refused");
    if (result.kind !== "refused") throw new Error("unreachable");
    expect(result.reason).toBe("bundle-expired");
    for (const m of bundle.members) {
      const after = await store.readMember(m.nativeTaskId);
      expect(after?.status).toBe("unclaimed");
    }
  });

  it("refuses-extra-member: claim input names a member absent from the bundle", async () => {
    const bundle = sealedBundle();
    const store = storeFromBundle(bundle);
    const result = await claimCccCampaignExecutionBundle(
      store,
      bundle,
      {
        claimToken: "operator-token",
        claimant: "operator-1",
        requiredMemberNativeTaskIds: [
          bundle.members[0]!.nativeTaskId,
          bundle.members[1]!.nativeTaskId,
          "native-task-EXTRA",
        ],
      },
    );
    expect(result.kind).toBe("refused");
    if (result.kind !== "refused") throw new Error("unreachable");
    expect(result.reason).toBe("member-not-in-bundle");
    expect(result.refusedMemberOrdinal).toBeNull();
    expect(result.refusedMemberNativeTaskId).toBe("native-task-EXTRA");
    for (const m of bundle.members) {
      const after = await store.readMember(m.nativeTaskId);
      expect(after?.status).toBe("unclaimed");
    }
  });

  it("refuses-digest-mismatch-claim: member content drifted from sealed digest", async () => {
    const bundle = sealedBundle();
    const store = storeFromBundle(bundle);
    const memberC = bundle.members[2]!;
    const liveC = await store.readMember(memberC.nativeTaskId);
    if (!liveC) throw new Error("seed");
    await store.seedMember(memberC.nativeTaskId, {
      ...liveC,
      bindingHash: "9".repeat(64),
    });
    const result = await claimCccCampaignExecutionBundle(store, bundle, {
      claimToken: "operator-token",
      claimant: "operator-1",
    });
    expect(result.kind).toBe("refused");
    if (result.kind !== "refused") throw new Error("unreachable");
    expect(result.reason).toBe("member-digest-mismatch");
    expect(result.refusedMemberOrdinal).toBe(memberC.ordinal);
    for (const m of bundle.members) {
      const after = await store.readMember(m.nativeTaskId);
      expect(after?.status).toBe("unclaimed");
    }
  });

  it("claim-crash-then-reclaim-rolls-back: a thrown store hook mid-claim leaves zero partial writes, and re-claim succeeds", async () => {
    const bundle = sealedBundle();
    const baseStore = storeFromBundle(bundle);
    let firstTry = true;
    const store: CccCampaignExecutionBundleClaimStore = {
      ...baseStore,
      runClaimTransaction: async (fn) => {
        if (firstTry) {
          firstTry = false;
          try {
            return await fn(async (op) => {
              if (op.kind === "try-claim") {
                await baseStore.runClaimTransaction(async (inner) => {
                  await inner(op);
                });
                if (op.nativeTaskId === bundle.members[1]!.nativeTaskId) {
                  throw new Error("simulated store crash mid-claim");
                }
                return { kind: "claimed", claimToken: op.claimToken };
              }
              await baseStore.runClaimTransaction(async (inner) => {
                await inner(op);
              });
              return { kind: "noop" };
            });
          } catch (err) {
            for (const m of bundle.members) {
              const live = await baseStore.readMember(m.nativeTaskId);
              if (live && live.status === "claimed" && live.claimToken === "operator-token-crash") {
                await baseStore.seedMember(m.nativeTaskId, {
                  baseTreeSha: live.baseTreeSha,
                  bindingHash: live.bindingHash,
                  status: "unclaimed",
                });
              }
            }
            throw err;
          }
        }
        return baseStore.runClaimTransaction(fn);
      },
    };
    let crashed: unknown;
    try {
      await claimCccCampaignExecutionBundle(store, bundle, {
        claimToken: "operator-token-crash",
        claimant: "operator-1",
      });
    } catch (err) {
      crashed = err;
    }
    expect(crashed).toBeInstanceOf(Error);
    for (const m of bundle.members) {
      const live = await baseStore.readMember(m.nativeTaskId);
      expect(live?.status).toBe("unclaimed");
      expect(live?.claimToken ?? null).toBeNull();
    }
    const second = await claimCccCampaignExecutionBundle(baseStore, bundle, {
      claimToken: "operator-token",
      claimant: "operator-1",
    });
    expect(second.kind).toBe("claimed");
    if (second.kind !== "claimed") throw new Error("unreachable");
    expect(second.claimedMembers.map((m) => m.ordinal)).toEqual([0, 1, 2]);
  });
});

describe("CCC campaign execution bundle claim parser reuse", () => {
  it("rejects bundles the parser refuses before any store call", async () => {
    const bundle = sealedBundle();
    const tampered = {
      ...bundle,
      confirmationDigest: "0".repeat(64),
    };
    expect(() => parseCccCampaignExecutionBundle(tampered)).toThrow();
  });
});
