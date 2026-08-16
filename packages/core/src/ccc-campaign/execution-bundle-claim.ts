import { parseCccCampaignExecutionBundle } from "./execution-bundle.js";
import type {
  CccCampaignExecutionBundle,
  CccCampaignExecutionBundleClaimInput,
  CccCampaignExecutionBundleClaimReason,
  CccCampaignExecutionBundleClaimResult,
  CccCampaignExecutionBundleClaimStoreMember,
  CccCampaignExecutionBundleClaimedMember,
} from "./types.js";

export type CccCampaignExecutionBundleClaimOp =
  | Readonly<{
      kind: "try-claim";
      nativeTaskId: string;
      claimToken: string;
      expectedBindingHash: string;
      expectedBaseTreeSha: string;
    }>
  | Readonly<{
      kind: "release-claim";
      nativeTaskId: string;
      claimToken: string;
    }>;

export type CccCampaignExecutionBundleClaimOpResult =
  | Readonly<{ kind: "claimed" }>
  | Readonly<{ kind: "no-op" }>
  | Readonly<{ kind: "already-claimed"; existingClaimToken: string }>
  | Readonly<{ kind: "missing" }>
  | Readonly<{ kind: "stale-base"; observedBaseTreeSha: string }>
  | Readonly<{ kind: "digest-mismatch"; observedBindingHash: string }>;

export type CccCampaignExecutionBundleClaimTxn = (
  op: CccCampaignExecutionBundleClaimOp,
) => Promise<CccCampaignExecutionBundleClaimOpResult>;

export type CccCampaignExecutionBundleClaimStore = Readonly<{
  runClaimTransaction: (
    fn: (tx: CccCampaignExecutionBundleClaimTxn) => Promise<CccCampaignExecutionBundleClaimResult>,
  ) => Promise<CccCampaignExecutionBundleClaimResult>;
  readMember: (nativeTaskId: string) => Promise<CccCampaignExecutionBundleClaimStoreMember | null>;
  seedMember?: (
    nativeTaskId: string,
    member: CccCampaignExecutionBundleClaimStoreMember,
  ) => Promise<void>;
}>;

export type InMemoryCccCampaignExecutionBundleClaimStoreOptions = Readonly<{
  initialMembers?: ReadonlyMap<string, CccCampaignExecutionBundleClaimStoreMember>;
  bundleTargetBase?: string;
}>;

export function createInMemoryCccCampaignExecutionBundleClaimStore(
  options: InMemoryCccCampaignExecutionBundleClaimStoreOptions = {},
): CccCampaignExecutionBundleClaimStore {
  const members = new Map<string, CccCampaignExecutionBundleClaimStoreMember>();
  if (options.initialMembers) {
    for (const [key, value] of options.initialMembers) {
      members.set(key, { ...value });
    }
  }
  const seed = async (
    nativeTaskId: string,
    member: CccCampaignExecutionBundleClaimStoreMember,
  ): Promise<void> => {
    members.set(nativeTaskId, { ...member });
  };
  return {
    runClaimTransaction: async (fn) => {
      const receipts: Array<{ nativeTaskId: string; claimToken: string }> = [];
      try {
        const result = await fn(async (op) => {
          if (op.kind === "release-claim") {
            const live = members.get(op.nativeTaskId);
            if (live && live.status === "claimed" && live.claimToken === op.claimToken) {
              const next: CccCampaignExecutionBundleClaimStoreMember = {
                baseTreeSha: live.baseTreeSha,
                bindingHash: live.bindingHash,
                status: "unclaimed",
              };
              members.set(op.nativeTaskId, next);
            }
            return { kind: "no-op" };
          }
          const live = members.get(op.nativeTaskId);
          if (!live) {
            return { kind: "missing" };
          }
          if (live.baseTreeSha !== op.expectedBaseTreeSha) {
            return { kind: "stale-base", observedBaseTreeSha: live.baseTreeSha };
          }
          if (live.bindingHash !== op.expectedBindingHash) {
            return { kind: "digest-mismatch", observedBindingHash: live.bindingHash };
          }
          if (live.status === "claimed") {
            return {
              kind: "already-claimed",
              existingClaimToken: live.claimToken ?? "",
            };
          }
          const updated: CccCampaignExecutionBundleClaimStoreMember = {
            baseTreeSha: live.baseTreeSha,
            bindingHash: live.bindingHash,
            status: "claimed",
            claimToken: op.claimToken,
          };
          members.set(op.nativeTaskId, updated);
          receipts.push({ nativeTaskId: op.nativeTaskId, claimToken: op.claimToken });
          return { kind: "claimed" };
        });
        return result;
      } catch (err) {
        for (let i = receipts.length - 1; i >= 0; i -= 1) {
          const r = receipts[i]!;
          const live = members.get(r.nativeTaskId);
          if (live && live.status === "claimed" && live.claimToken === r.claimToken) {
            members.set(r.nativeTaskId, {
              baseTreeSha: live.baseTreeSha,
              bindingHash: live.bindingHash,
              status: "unclaimed",
            });
          }
        }
        throw err;
      }
    },
    readMember: async (nativeTaskId) => {
      const live = members.get(nativeTaskId);
      return live ? { ...live } : null;
    },
    seedMember: seed,
  };
}

function refusal(
  reason: CccCampaignExecutionBundleClaimReason,
  ordinal: number | null,
  nativeTaskId: string | null,
  rolledBackMemberCount: number,
): CccCampaignExecutionBundleClaimResult {
  return {
    kind: "refused",
    reason,
    refusedMemberOrdinal: ordinal,
    refusedMemberNativeTaskId: nativeTaskId,
    rolledBackMemberCount,
  };
}

export async function claimCccCampaignExecutionBundle(
  store: CccCampaignExecutionBundleClaimStore,
  bundleInput: unknown,
  input: CccCampaignExecutionBundleClaimInput,
): Promise<CccCampaignExecutionBundleClaimResult> {
  const bundle: CccCampaignExecutionBundle = parseCccCampaignExecutionBundle(bundleInput);
  const claimToken = input.claimToken;
  if (typeof claimToken !== "string" || claimToken.length === 0) {
    throw new Error("CCC execution bundle claim requires a non-empty claim token");
  }
  if (typeof input.claimant !== "string" || input.claimant.length === 0) {
    throw new Error("CCC execution bundle claim requires a non-empty claimant");
  }
  if (Date.parse(bundle.bundleExpiresAt) <= Date.now()) {
    return refusal("bundle-expired", null, null, 0);
  }
  let requiredMembers: readonly string[] | null = null;
  if (input.requiredMemberNativeTaskIds !== undefined) {
    requiredMembers = [...input.requiredMemberNativeTaskIds];
    const seen = new Set<string>();
    for (const id of requiredMembers) {
      if (seen.has(id)) {
        return refusal("duplicate-required-member", null, id, 0);
      }
      seen.add(id);
    }
  }
  return store.runClaimTransaction(async (tx) => {
    const claimed: CccCampaignExecutionBundleClaimedMember[] = [];
    const rollback = async (): Promise<void> => {
      for (let i = claimed.length - 1; i >= 0; i -= 1) {
        const c = claimed[i]!;
        await tx({
          kind: "release-claim",
          nativeTaskId: c.nativeTaskId,
          claimToken: c.claimToken,
        });
      }
      claimed.length = 0;
    };
    try {
      const bundleMemberIds = new Set(bundle.members.map((m) => m.nativeTaskId));
      if (requiredMembers) {
        for (const id of requiredMembers) {
          if (!bundleMemberIds.has(id)) {
            const rolled = claimed.length;
            await rollback();
            return refusal("member-not-in-bundle", null, id, rolled);
          }
        }
        for (const m of bundle.members) {
          if (!requiredMembers.includes(m.nativeTaskId)) {
            const rolled = claimed.length;
            await rollback();
            return refusal("missing-required-member", m.ordinal, m.nativeTaskId, rolled);
          }
        }
      }
      for (const member of bundle.members) {
        const result = await tx({
          kind: "try-claim",
          nativeTaskId: member.nativeTaskId,
          claimToken,
          expectedBindingHash: member.bindingHash,
          expectedBaseTreeSha: bundle.targetBase,
        });
        if (result.kind === "claimed") {
          claimed.push({
            ordinal: member.ordinal,
            nativeTaskId: member.nativeTaskId,
            semanticTaskId: member.semanticTaskId,
            bindingHash: member.bindingHash,
            claimToken,
          });
          continue;
        }
        const rolled = claimed.length;
        await rollback();
        if (result.kind === "already-claimed") {
          return refusal("member-already-claimed", member.ordinal, member.nativeTaskId, rolled);
        }
        if (result.kind === "stale-base") {
          return refusal("member-stale-base", member.ordinal, member.nativeTaskId, rolled);
        }
        if (result.kind === "digest-mismatch") {
          return refusal("member-digest-mismatch", member.ordinal, member.nativeTaskId, rolled);
        }
        if (result.kind === "missing") {
          return refusal("member-not-in-bundle", member.ordinal, member.nativeTaskId, rolled);
        }
        return refusal("member-not-in-bundle", member.ordinal, member.nativeTaskId, rolled);
      }
      return {
        kind: "claimed",
        bundleId: bundle.bundleId,
        confirmationDigest: bundle.confirmationDigest,
        claimToken,
        claimedMembers: [...claimed],
      };
    } catch (err) {
      await rollback();
      throw err;
    }
  });
}
