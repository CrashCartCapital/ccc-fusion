import { parseCccCampaignExecutionBundle } from "./execution-bundle.js";
import type {
  CccCampaignExecutionBundle,
  CccCampaignExecutionBundleCustodyInput,
  CccCampaignExecutionBundleCustodyRefusalReason,
  CccCampaignExecutionBundleCustodyResult,
  CccCampaignExecutionBundleCustodyStoreMember,
} from "./types.js";

/**
 * Ops the custody transition issues against the backing store. Mirrors the
 * S02 claim op boundary: a single transaction hands the caller an executor
 * that either captures the transition or reports a typed no-write outcome.
 */
export type CccCampaignExecutionBundleCustodyOp =
  | Readonly<{
      kind: "record-consumed";
      nativeTaskId: string;
      claimToken: string;
      memberDigest: string;
      custody: "executing" | "done" | "refused";
      refusalReason?: string;
      consumedAt: string;
    }>
  | Readonly<{
      kind: "read-custody";
      nativeTaskId: string;
    }>;

export type CccCampaignExecutionBundleCustodyOpResult =
  | Readonly<{ kind: "recorded" }>
  | Readonly<{ kind: "missing" }>
  | Readonly<{ kind: "not-claimed" }>
  | Readonly<{ kind: "already-consumed"; existingCustody: string }>
  | Readonly<{ kind: "claim-token-mismatch" }>;

export type CccCampaignExecutionBundleCustodyTxn = (
  op: CccCampaignExecutionBundleCustodyOp,
) => Promise<CccCampaignExecutionBundleCustodyOpResult>;

/**
 * Store seam consumed custody runs against. `runCustodyTransaction` is the
 * single write boundary (same idiom as S02's `runClaimTransaction`);
 * `readBundle`/`readMember` are reads; `readCustody` surfaces the extended
 * per-member custody row (claimed/executing/done/refused + consumedAt).
 */
export type CccCampaignExecutionBundleCustodyStore = Readonly<{
  runCustodyTransaction: (
    fn: (tx: CccCampaignExecutionBundleCustodyTxn) => Promise<CccCampaignExecutionBundleCustodyResult>,
  ) => Promise<CccCampaignExecutionBundleCustodyResult>;
  readBundle: (bundleId: string) => Promise<unknown>;
  readMember: (nativeTaskId: string) => Promise<CccCampaignExecutionBundleCustodyStoreMember | null>;
  readCustody: (nativeTaskId: string) => Promise<CccCampaignExecutionBundleCustodyStoreMember | null>;
}>;

export type InMemoryCccCampaignExecutionBundleCustodyStoreOptions = Readonly<{
  bundle?: unknown;
  initialMembers?: ReadonlyMap<string, CccCampaignExecutionBundleCustodyStoreMember>;
}>;

/**
 * Reference in-memory implementation of the custody store. A member row is
 * the S02 claim row extended with optional custody fields (`status` may be
 * `executing`/`done`/`refused`, plus `consumedAt`/`refusalReason`). Only the
 * `record-consumed` op mutates, and only the named member — one member's
 * consumption can never touch another member's row.
 */
export function createInMemoryCccCampaignExecutionBundleCustodyStore(
  options: InMemoryCccCampaignExecutionBundleCustodyStoreOptions = {},
): CccCampaignExecutionBundleCustodyStore {
  const members = new Map<string, CccCampaignExecutionBundleCustodyStoreMember>();
  if (options.initialMembers) {
    for (const [key, value] of options.initialMembers) {
      members.set(key, { ...value });
    }
  }
  return {
    runCustodyTransaction: async (fn) =>
      fn(async (op) => {
        if (op.kind === "read-custody") {
          const live = members.get(op.nativeTaskId);
          return live
            ? { kind: "recorded" as const }
            : { kind: "missing" as const };
        }
        const live = members.get(op.nativeTaskId);
        if (!live) {
          return { kind: "missing" };
        }
        if (live.status === "done" || live.status === "refused") {
          return { kind: "already-consumed", existingCustody: live.status };
        }
        if (live.status !== "claimed" && live.status !== "executing") {
          return { kind: "not-claimed" };
        }
        if (live.claimToken !== op.claimToken) {
          return { kind: "claim-token-mismatch" };
        }
        const next: CccCampaignExecutionBundleCustodyStoreMember = {
          baseTreeSha: live.baseTreeSha,
          bindingHash: live.bindingHash,
          status: op.custody,
          claimToken: live.claimToken,
          ...(op.custody === "executing" ? {} : { consumedAt: op.consumedAt }),
          ...(op.refusalReason ? { refusalReason: op.refusalReason } : {}),
        };
        members.set(op.nativeTaskId, next);
        return { kind: "recorded" };
      }),
    readBundle: async (bundleId) => {
      if (!options.bundle) {
        return null;
      }
      try {
        const parsed = parseCccCampaignExecutionBundle(options.bundle);
        return parsed.bundleId === bundleId ? parsed : null;
      } catch {
        return null;
      }
    },
    readMember: async (nativeTaskId) => {
      const live = members.get(nativeTaskId);
      return live ? { ...live } : null;
    },
    readCustody: async (nativeTaskId) => {
      const live = members.get(nativeTaskId);
      return live ? { ...live } : null;
    },
  };
}

function custodyRefusal(
  reason: CccCampaignExecutionBundleCustodyRefusalReason,
  nativeTaskId: string,
): CccCampaignExecutionBundleCustodyResult {
  return {
    kind: "refused",
    reason,
    nativeTaskId,
  };
}

/**
 * Record ONE member's consumption of its claim authorization: the
 * claimed → executing → done/refused transition. No re-confirmation: the
 * bundle's confirmation digest was fixed at claim time (S02); consumption
 * only moves the named member forward. Cross-member drift is refused —
 * the caller must present the member's OWN digest (matched against the
 * sealed bundle member set), and the claiming operator's claim token.
 */
export async function recordCccCampaignBundleMemberConsumed(
  store: CccCampaignExecutionBundleCustodyStore,
  bundleId: string,
  input: CccCampaignExecutionBundleCustodyInput,
): Promise<CccCampaignExecutionBundleCustodyResult> {
  if (typeof input.nativeTaskId !== "string" || input.nativeTaskId.length === 0) {
    throw new Error("CCC execution bundle custody requires a non-empty native task ID");
  }
  if (typeof input.memberDigest !== "string" || input.memberDigest.length === 0) {
    throw new Error("CCC execution bundle custody requires a member digest");
  }
  if (typeof input.claimToken !== "string" || input.claimToken.length === 0) {
    throw new Error("CCC execution bundle custody requires a non-empty claim token");
  }
  if (input.outcome !== "executing" && input.outcome !== "done" && input.outcome !== "refused") {
    throw new Error("CCC execution bundle custody outcome must be executing, done, or refused");
  }
  const stored = await store.readBundle(bundleId);
  if (stored === null || stored === undefined) {
    return custodyRefusal("unknown-bundle", input.nativeTaskId);
  }
  const bundle: CccCampaignExecutionBundle = parseCccCampaignExecutionBundle(stored);
  if (bundle.bundleId !== bundleId) {
    return custodyRefusal("unknown-bundle", input.nativeTaskId);
  }
  const member = bundle.members.find((m) => m.nativeTaskId === input.nativeTaskId);
  if (!member) {
    return custodyRefusal("member-not-in-bundle", input.nativeTaskId);
  }
  if (member.memberDigest !== input.memberDigest) {
    return custodyRefusal("member-digest-mismatch", input.nativeTaskId);
  }
  return store.runCustodyTransaction(async (tx) => {
    const result = await tx({
      kind: "record-consumed",
      nativeTaskId: input.nativeTaskId,
      claimToken: input.claimToken,
      memberDigest: input.memberDigest,
      custody: input.outcome,
      refusalReason: input.refusalReason,
      consumedAt: new Date().toISOString(),
    });
    if (result.kind === "recorded") {
      return {
        kind: "consumed",
        bundleId,
        nativeTaskId: input.nativeTaskId,
        custody: input.outcome,
      };
    }
    if (result.kind === "missing") {
      return custodyRefusal("member-not-in-bundle", input.nativeTaskId);
    }
    if (result.kind === "already-consumed") {
      return custodyRefusal("member-already-consumed", input.nativeTaskId);
    }
    if (result.kind === "not-claimed") {
      return custodyRefusal("member-not-claimed", input.nativeTaskId);
    }
    return custodyRefusal("claim-token-mismatch", input.nativeTaskId);
  });
}
