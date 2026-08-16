---
title: "S03: bundle status surface + consumed custody"
type: feature
status: implemented
date: 2026-08-16
slice: S03
milestone: "Bundle execution approval"
origin: W1 Tasks 3+4 sealed window (lane B-T3+T4)
---
# S03: bundle status surface + consumed custody
## Stack Role
Operator-facing status and cross-task custody for a claimed bundle. Operators see
ONE confirmation digest (the bundle's) with per-member custody — no per-member
digest noise. Task consumption updates exactly one member without re-confirmation
and without touching siblings.
## Status surface (T3)
`describeCccCampaignExecutionBundle` (`packages/core/src/ccc-campaign/execution-bundle-status.ts`)
is a pure read over the store seam: it re-parses the sealed bundle (S01 parser,
strict closed-set keys), reads per-member custody rows, and returns a structured
status object: bundle id, the single confirmationDigest, memberSetHash, expiry,
and per-member entries {nativeTaskId, semanticTaskId, actionId, status:
claimed | executing | done | refused, consumedAt?, refusalReason?}.
Unknown bundle id is a typed refusal (`refuses-status-unknown-bundle`) — never an
empty or fabricated status.
## Consumed custody (T4)
`recordCccCampaignBundleMemberConsumed`
(`packages/core/src/ccc-campaign/execution-bundle-custody.ts`) is a pure state
transition inside the store's transaction boundary: claimed → executing →
done/refused. Guards (each a typed refusal): member must exist in the bundle,
must not already be consumed (`already-consumed`), must be claimed/executing
(`not-claimed`), and the claim token must match (`claim-token-mismatch`).
Marking member B with member A's identity/digest refuses
(`refuses-cross-member-drift`); member A's consumption leaves member B untouched
(`consumed-custody-updates-member-only`). No provider dispatch anywhere.
## Store seam
`CccCampaignExecutionBundleCustodyStore` mirrors the S02 claim-store idiom:
in-memory default implementation, `recordConsumed` runs inside a
`runClaimTransaction`-style boundary. The wider custody row type
(`CccCampaignExecutionBundleCustodyStoreMember`, additive in types.ts) extends
the S02 claim member with `executing`/`done`/`refused` statuses plus
`consumedAt` / `refusalReason`. PG schema wiring is a later slice (S05).
## Tests
`packages/core/src/__tests__/ccc-campaign-execution-bundle-status.test.ts` —
8 tests incl. the three named refusals above; RED captured pre-implementation
(`orchestration/evidence/laneB-T34-red.txt`), GREEN post
(`laneB-T34-green.txt`). Sibling suites unaffected (23/23 across S01–S03).
## Note
Lane agent died to a provider timeout mid-cleanup; orchestrator completed the
remaining artifacts (one stale type-name fix in execution-bundle-custody.ts,
this note, and the changeset). Code semantics untouched by that fix.

Evidence class: FAKE-TESTED (in-memory store; no live model, no campaign).
