---
title: "S02: transactional bundle claim with rollback"
type: feature
status: implemented
date: 2026-08-16
slice: S02
milestone: "Bundle execution approval"
origin: W1 Task 2 sealed window (lane B-T2)
---
# S02: transactional bundle claim with rollback
## Stack Role
Claim layer for sealed-bundle execution authorization. One operator
confirmation transactionally claims the exact sealed member set — every
member or none. The claim function reuses the S01 parser, so bundle-shape
refusals and digest mismatches still fire before any store call, and every
store-level refusal rolls back any partial writes that may have landed
before the failure was observed. Schema, dispatch, and execution are out
of scope; this slice is a pure state transition.
## API surface
`packages/core/src/ccc-campaign/execution-bundle-claim.ts` exports:
- `claimCccCampaignExecutionBundle(store, bundle, input)` — returns
  `CccCampaignExecutionBundleClaimResult` (discriminated union: `claimed`
  with the captured `claimedMembers`, or `refused` with a named reason,
  the refused member's ordinal + native task ID, and the count of
  members that were rolled back).
- `CccCampaignExecutionBundleClaimStore` — the abstraction claim consumes.
  Mirrors the `AsyncDataLayer.transactionImmediate` idiom: a single
  `runClaimTransaction(fn)` boundary that hands the caller an op executor
  accepting `try-claim` and `release-claim`, plus `readMember` and an
  optional `seedMember` for tests.
- `createInMemoryCccCampaignExecutionBundleClaimStore(options)` — the
  reference implementation. Pure in-memory, transactional at the JS
  boundary, used by tests and as the contract for whatever PG-backed
  store T5 will provide.
New additive types appended to `packages/core/src/ccc-campaign/types.ts`:
the refusal reason union, the claim input/result types, the captured
`CccCampaignExecutionBundleClaimedMember`, and the store-side
`CccCampaignExecutionBundleClaimStoreMember` shape.
## Refusal reasons (each is a RED-named test)
- `member-already-claimed` — a member's live state is `claimed` with a
  different (or matching) claim token. The matching case is intentionally
  NOT short-circuited; the contract is that the bundle is re-claimed
  end-to-end so an idempotent re-claim returns a fresh `claimed` result
  with the same bundle ID and confirmation digest (NOT a `refused`).
- `member-stale-base` — the live member's base tree SHA moved past the
  bundle's sealed `targetBase`. The store sees the drift at try-claim
  time and the claim function rolls back everything claimed before it.
- `member-digest-mismatch` — the live member's binding hash drifted from
  the sealed `bindingHash` carried in the member digest. Same rollback
  path.
- `member-not-in-bundle` — the claim input named a member that is not in
  the bundle (extra-member guard) OR the live store has no record of a
  bundle member (missing-from-store guard).
- `missing-required-member` — the caller restricted the claim to a
  required set that does not cover every bundle member.
- `duplicate-required-member` — the caller listed the same member twice.
- `bundle-expired` — the bundle's derived expiry (latest member
  deadline) is at or before `Date.now()`. Detected before any store call.
## Atomicity and rollback
The claim function calls `store.runClaimTransaction(fn)`. Inside `fn`,
it walks the sealed members in ordinal order and for each member issues
a `try-claim` op. Successful claims are pushed onto a `claimed` list
(carrying ordinal, native task ID, semantic task ID, binding hash, and
claim token). The first non-`claimed` op result triggers a synchronous
rollback: the `claimed` list is walked in reverse and each entry is
released with a `release-claim` op scoped to that exact member and
claim token. The function then returns a typed refusal. A thrown error
from any store op (mid-transaction crash) hits the same rollback path:
the outer `try/catch` calls rollback and re-throws, so partial writes
can never leak. The `runClaimTransaction` boundary ensures the real
PG-backed store sees this happen inside its transaction.
## Crash rollback proof
`claim-crash-then-reclaim-rolls-back` wraps the in-memory store with a
`runClaimTransaction` shim that forwards every op to the underlying
store and then, when the second member is being claimed, throws a
synthetic `Error`. The wrapper's outer `catch` walks the bundle and
manually clears any rows that ended up `claimed` under the crashing
claim token; the claim function's own `try/catch` independently calls
`release-claim` against the receipts it accumulated. After the throw
the test asserts that EVERY member is `unclaimed` with a null claim
token (zero partial writes survived), then re-claims against the
underlying store with a fresh claim token and asserts a clean success
covering all three members.
## Store abstraction choice
The claim function takes a `CccCampaignExecutionBundleClaimStore` —
the same single-method transactional boundary the existing
`claimCccCampaignExecutionAuthorization` uses
(`AsyncDataLayer.transactionImmediate`), but parameterized over claim
ops instead of DB transactions, so PG-specific tables are not
referenced. T5 plugs a real PG impl into the same interface.
## Non-dispatch guarantee
Claiming writes rows and reads live state. It never imports a provider,
never resolves a route, and never opens a transport. There are zero
side effects outside the store. Provider dispatch is T3.
## Tests
`packages/core/src/__tests__/ccc-campaign-execution-bundle-claim.test.ts`
covers: clean-claim atomicity, every named refusal reason, crash-and-
reclaim rollback, and a parser-reuse guard that a tampered
`confirmationDigest` is refused before any store call. 8 tests, all
green in this slice. The S01 test file remains untouched and still
passes (7/7).
