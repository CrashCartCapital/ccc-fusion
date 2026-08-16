import { parseCccCampaignExecutionBundle } from "./execution-bundle.js";
import type {
  CccCampaignExecutionBundle,
  CccCampaignExecutionBundleCustodyStoreMember,
  CccCampaignExecutionBundleMemberCustodyOutcome,
  CccCampaignExecutionBundleMemberStatus,
  CccCampaignExecutionBundleStatusResult,
} from "./types.js";

/**
 * Store seam the status surface consumes. Read-only: describing a bundle's
 * custody must never mutate it. `readBundle` returns the serialized bundle
 * (parsed via the S01 parser); `readMember` returns the live per-member
 * custody row — the S02 claim row widened with the T4 consumption states.
 */
export type CccCampaignExecutionBundleStatusStore = Readonly<{
  readBundle: (bundleId: string) => Promise<unknown>;
  readMember: (nativeTaskId: string) => Promise<CccCampaignExecutionBundleCustodyStoreMember | null>;
}>;

const STORE_CUSTODY_BY_STATUS: Readonly<
  Record<string, CccCampaignExecutionBundleMemberStatus>
> = {
  unclaimed: "unclaimed",
  claimed: "claimed",
  executing: "executing",
  done: "done",
  refused: "refused",
};

/**
 * Map a live store member row onto the surfaced custody state. The claim
 * store (S02) only ever writes `unclaimed`/`claimed`; the custody store (T4)
 * extends the same row shape with `executing`/`done`/`refused`. Anything
 * else is surfaced as `unknown`, never silently coerced.
 */
function custodyFromStoreMember(
  member: CccCampaignExecutionBundleCustodyStoreMember,
): CccCampaignExecutionBundleMemberStatus {
  return STORE_CUSTODY_BY_STATUS[member.status] ?? "unknown";
}

/**
 * Operator status surface for a claimed (or claimable) execution bundle.
 * Surfaces exactly ONE confirmation digest — the bundle's — at the top
 * level; members carry only identity (ordinal, native/semantic task IDs)
 * and their custody state, never per-member digest noise. Refuses with a
 * typed `unknown-bundle` refusal when the store has no bundle under the
 * requested id. Pure read: no store mutation, no re-confirmation.
 */
export async function describeCccCampaignExecutionBundle(
  store: CccCampaignExecutionBundleStatusStore,
  bundleId: string,
): Promise<CccCampaignExecutionBundleStatusResult> {
  const stored = await store.readBundle(bundleId);
  if (stored === null || stored === undefined) {
    return {
      kind: "refused",
      reason: "unknown-bundle",
      bundleId,
    };
  }
  const bundle: CccCampaignExecutionBundle = parseCccCampaignExecutionBundle(stored);
  const members = [];
  const summary = {
    total: 0,
    unclaimed: 0,
    claimed: 0,
    executing: 0,
    done: 0,
    refused: 0,
    unknown: 0,
  };
  for (const member of bundle.members) {
    const live = await store.readMember(member.nativeTaskId);
    const custody: CccCampaignExecutionBundleMemberStatus = live
      ? custodyFromStoreMember(live)
      : "unknown";
    const refusalReason = custody === "refused" && live?.refusalReason
      ? live.refusalReason
      : null;
    const outcome: CccCampaignExecutionBundleMemberCustodyOutcome | null
      = custody === "done" || custody === "refused"
        ? { custody, consumedAt: live?.consumedAt ?? null }
        : null;
    members.push({
      ordinal: member.ordinal,
      nativeTaskId: member.nativeTaskId,
      semanticTaskId: member.semanticTaskId,
      actionId: member.actionId,
      custody,
      refusalReason,
      outcome,
    });
    summary.total += 1;
    summary[custody] += 1;
  }
  return {
    kind: "status",
    bundleId: bundle.bundleId,
    campaignId: bundle.campaignId,
    confirmationDigest: bundle.confirmationDigest,
    memberSetHash: bundle.memberSetHash,
    bundleExpiresAt: bundle.bundleExpiresAt,
    claimed: summary.claimed + summary.executing > 0,
    members,
    summary: {
      total: summary.total,
      unclaimed: summary.unclaimed,
      claimed: summary.claimed,
      executing: summary.executing,
      done: summary.done,
      refused: summary.refused,
    },
  };
}
