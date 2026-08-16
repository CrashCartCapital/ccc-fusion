---
"@runfusion/fusion": patch
---
summary: Add the CCC campaign execution bundle claim layer with all-or-nothing transactional rollback over the sealed member set.
category: feature
dev: Introduces ccc-campaign.execution-bundle.claim in @runfusion/fusion core. claimCccCampaignExecutionBundle reuses the S01 parser, enters a single store.runClaimTransaction boundary, and atomically claims every sealed member or rolls back every partial write with a typed refusal. Refuses member-already-claimed, member-stale-base, member-digest-mismatch, member-not-in-bundle (extra-member guard), missing-required-member, duplicate-required-member, and bundle-expired (latest-member-deadline). Pure state transition — no provider dispatch. The CccCampaignExecutionBundleClaimStore interface mirrors the AsyncDataLayer.transactionImmediate idiom and accepts the same op boundary the existing claimCccCampaignExecutionAuthorization uses; PG schema wiring is left to a later slice. New additive types appended to packages/core/src/ccc-campaign/types.ts: ClaimInput, ClaimResult, ClaimReason union, ClaimedMember, ClaimStoreMember, ClaimMemberStatus.
