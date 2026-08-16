---
title: "S01: bundle schema + confirmation digest"
type: feature
status: implemented
date: 2026-08-16
slice: S01
milestone: "Bundle execution approval"
origin: W1 Task 1 sealed window (lane B-T1, re-dispatch 1)
---
# S01: bundle schema + confirmation digest

## Stack Role

Schema layer for sealed-bundle execution authorization. One confirmation
digest binds the COMPLETE member set (import, workflow, execution policy,
and every member's execution route) so no partial or drifted member set can
claim operator approval. Claiming and execution are out of scope here; this
slice only seals and re-validates.

## Schema

Three schema constants in `packages/core/src/ccc-campaign/types.ts`:

- `CCC_CAMPAIGN_EXECUTION_BUNDLE_SCHEMA_VERSION` — `ccc-campaign.execution-bundle.v1`
- `CCC_CAMPAIGN_EXECUTION_BUNDLE_MEMBER_SCHEMA_VERSION` — `ccc-campaign.execution-bundle-member.v1`
- `CCC_CAMPAIGN_EXECUTION_BUNDLE_MEMBER_SET_SCHEMA_VERSION` — `ccc-campaign.execution-bundle-member-set.v1`

`createCccCampaignExecutionBundle` (`packages/core/src/ccc-campaign/execution-bundle.ts`)
canonicalizes each member, seals a per-member digest over its identity, route
digest, and authority binding hash, then seals a member-set hash over the
ordinal-and-digest pairs, and finally the confirmation digest over the bundle
identity fields plus the member-set hash. Members are sorted by ordinal
before hashing so caller ordering cannot change the digest.

## Confirmation digest coverage

The confirmation digest covers: project, import, campaign, idempotency key,
workflow ID and IR hash, packet/sidecar/bundle/manifest hashes,
execution-policy SHA-256, target repository and base, and the member-set
hash (which transitively covers every member digest, and through each
member digest every member's full canonical bytes including its execution
route). A digest computed over any subset of members cannot validate over
the complete set, and a member whose bytes diverge from its stated digest
refuses at parse.

## Determinism

Digest serialization uses `canonicalCccPrdJson` from
`packages/core/src/ccc-prd/contract.ts` — plain-object recursive
JSON with code-unit-sorted keys and `JSON.stringify` scalar encoding —
hashed with SHA-256 (`node:crypto`). This keeps bundle digests on the same
canonical-bytes footing as the rest of the CCC PRD contract.

## Expiry

`bundleExpiresAt` is derived, never asserted: it is the LATEST member
deadline at seal time. Parse refuses any expiry that is not exactly the
latest member deadline. Schema-level only; wall-clock enforcement at claim
time is T2's surface.

## Strict closed-set key validation

Both the bundle object and each member use `exactKeys` against a closed key
set. Any unknown key — bundle-level or member-level — refuses with
"fields must be exactly ...". Missing keys refuse the same way.

## Refusals (named, test-enforced)

- `refuses-digest-over-partial-member-set` — a digest sealed over a subset
  must not validate over the complete set, and a complete-set digest must
  not validate over a dropped-member set.
- `refuses-mismatched-member-digest` — a member whose content diverges from
  its stated digest refuses, and self-consistent member drift (re-sealed
  member under an unchanged bundle digest) refuses as a confirmation-digest
  mismatch.
- `refuses-unknown-bundle-keys` — unknown bundle or member keys refuse.

## Re-seal rule

Any re-seal changing the task set, dependency edges, or owned paths requires
a fresh operator digest confirmation at the wave boundary; autonomous
replan is proposal-only and can never re-seal on its own. Only
digest-preserving re-freezes — identical task set and identical member
digests, with updated base trees — may re-seal without operator action.
Nothing looser: the member-set hash pins the task set, each member digest
pins its routes and owned-path binding, and the confirmation digest pins
them all together, so any change to tasks, edges, or owned paths breaks the
digest and forces the operator back into the loop.

## Tests

`packages/core/src/__tests__/ccc-campaign-execution-bundle.test.ts` — 7
tests, all passing, including the three named refusals above.
