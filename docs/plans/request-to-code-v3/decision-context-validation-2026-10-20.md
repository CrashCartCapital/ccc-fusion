# Decision-context repair and remaining live-proof blockers — 2026-10-20

**Source repair implemented; live acceptance remains unproved.** This continues the locked October16 request-to-code PRD, J01–J05 and V00–V05, on the single integration branch `agent/request-to-code-v3`. The [actual installed trials](./live-proof-2026-10-20.md) remain failed/manual evidence. No failed run was rewritten or resumed, and no new live execution occurred during this repair.

## What changed and why

The live intent question copied the prompt example's64-zero context digest. Its envelope held the real request digest. Publication and answer admission accepted the mismatch; revision2 then correctly failed the existing provenance guard. The new shared validator enforces that same exact key/digest rule earlier:

- Native artifact submission refuses context outside the sealed input packet, including a valid key with the wrong digest or an unknown key. The bound tool-schema validator returns feedback so the model can correct its submission within the existing call limit.
- Intent-stage acceptance and replay apply the same rule, including sessions supplied through a custom port, and check the expected request/answer input packet.
- Explicit question display and transactional answer admission share one checked reader. It validates the immutable content digest, JSON/schema and context binding before an answer can advance the revision, publish an artifact, append an answer event or requeue work.
- Ordinary metadata inspection and cancellation still work when question content is malformed.
- Answer provenance uses the shared predicate without relaxing the original rule. Fixed `CCC_PLANNING_REVISION_STALE` diagnostics survive host error mapping; arbitrary exception prose stays out of run audit.
- The decision example now uses `context: []`. Intent promptv2 tells the model to copy exact sealed references and never invent them. The initial request reference is visible even before an operator answer exists.

There is a patch changeset for the published CLI. No dependency, runtime pin, worker model, budget, provider route, sandbox policy, cancellation rule or dashboard behavior changed. The product pins remain `glm/glm-5.3`, `glm/glm-5.3-flash`, `minimax/MiniMax-M3`.

## Validation and evidence

The behavioral REDs were observed before the relevant production repair: native publication resolved bad-reference submissions; checked status displayed the zero digest; transactional answer admission advanced torevision2; a custom session parked the bad question; host diagnostics became INTERNAL_ERROR; and the rendered prompt contained the zero example and omitted the initial reference.

The owning GREEN checks passed 88 engine assertions across five files and 97 real-PostgreSQL assertions (52 control, 22 front-stage, 23 host/race), with zero skipped. Each PostgreSQL invocation created its own fresh cluster and stopped it in `finally`; these tests did not use the retained live-proof database. Node24.16.0 and pnpm10.33.0 were verified.

| Command | Observed result |
| --- | --- |
| `pnpm --filter @fusion/core typecheck` | Exit0 |
| `pnpm --filter @fusion/core build` | Exit0 |
| `pnpm --filter @fusion/engine typecheck` | Exit0 after core build |
| `pnpm --filter @fusion/engine build` | Exit0 |
| `pnpm --filter @runfusion/fusion typecheck` | Exit0 |
| `pnpm --filter @runfusion/fusion build` | Exit0 |
| `pnpm exec eslint` over the18 changed source/test/inventory files | Exit0 |
| Independent frozen-diff review | ACCEPT for a86d3a42; final fixture-only closure review pending for b3be39fe |
| First `pnpm verify:ccc-planning-offline`, clean3c61a5da3 | FAIL: all51 groups executed,1418 pass /2 fail /0 skip; H1z Y2/Y3 used incomplete question fixtures |
| Final `pnpm verify:ccc-planning-offline` after fixture correction | PENDING |

Only the four owning proof cards gained the10 actual regression names. Inventory:43 cards,57 targeted commands,51 offline commands,1420 exact names; SHA-256 `cdafa9e5adbadf96cf50ad3f231e76dcf94248de6d10b93960784cb3dcbcf695`. No group, hang bound, retry or timeout was expanded.

Evidence is in `.archive/custody-20261020/decision-context-repair/`: exact PostgreSQL command reports and raw logs, condensed engine RED/GREEN observations, verification argv/output and the frozen review diff. Setup mistakes are retained separately: missing psql/config, an unpublished input fixture, then a project-unbound fixture were setup failures, not behavioral RED. An initial engine typecheck saw stale core declaration output; core build resolved it. All final owning checks passed without weakening assertions.

The first closed gate exposed two deterministic positive-fixture errors: the host/race helper omitted the already required `options` and `context` fields. The new answer guard correctly refused those malformed questions. Two fixtures now contain the complete schema; all23 owning PostgreSQL tests pass with the existing answer-race/cancel assertions unchanged. No test was skipped, quarantined, renamed or given extra time. Production bytes are unchanged from the accepted first review. This is fixture maintenance for the stricter validated contract, not a flaky-test workaround. The failed full report remains evidence; it is not counted as a pass. Raw logs and unified diffs retain exact output whitespace; authored source/docs/JSON pass scoped whitespace checks.

Independent review used the advisory `agy-bridge` route with effective `gemini-3.8-flash-high`, separately from product worker execution. It accepted frozen diff SHA-256 `a86d3a42a7b0ab8e94db4277a4d9c36e2299e4fc2172b678205e77574678a686`, with no blockers. The final fixture-only candidate is `b3be39fe265b7db06bcc00213152b041d91a0b21bce2ac6f4314ffe71bf105b7`. A separate cancellation-design review confirmed the current unknown-outcome deadlock. Its suggested cooperative waiting does not by itself meet locked J03's successful control within 2,000ms; operator attestation alone is not provider proof, and relaxing D45 is rejected in this repair. Sanitized review text and explicit adjudication omit session tokens. The initial automatic model-discovery attempt failed; a normal read-only `agy models` call established the exact explicit review route.

## Exactly what still blocks the live proofs

| Proof | Remaining blocker and next prerequisite |
| --- | --- |
| Live spec I1 / V02 | The repaired source has not been installed or exercised end to end. The old installed image96b still contains the defect. Finish source validation/review, build a separate exact installed candidate, verify its full manifest and actual native confinement qualification, then obtain its exact runtime-bound typed receipt with the required6h20m admission headroom. Run a new disposable spec through answer, all planning/review stages, oracle and certificate. The old failed spec is terminal and cannot serve as the repaired proof. |
| Live control / V03 | The actual active-stream pause aborted a provider call without a terminal receipt, leaving `dispatched_unknown`. D45/lost-connection guards correctly forbid completed settlement while that outcome is unknown. Local closure does not establish upstream completion. Locked October16 J03 also requires exit0 within 2,000ms, stopped local children, idempotent duplicates and stale-output fencing; waiting indefinitely for a stream is insufficient. A bounded, evidence-backed upstream cancellation/terminal-acknowledgement mechanism compatible with those requirements is unbuilt/unproven. If a different settlement contract is desired, it needs an explicit decision; this patch neither changes it nor fabricates ledger outcomes. New implementation would require validation and a newly bound installed trial. |
| Live build I2 / V04 | The authorized normal checkout retry already exited126: `safeexec: BLOCKED (no usable TTY; cannot prompt)`. That exact retry is exhausted. No further checkout or equivalent HEAD-changing workaround is authorized. Build also depends on the terminal planning prerequisites. |
| V00 / V05, dashboard and main | Both mandatory terminal proofs have not passed. No merge, release, dashboard promotion or global install is permitted. |

The previous live run IDs remain `ccc-plan:dfa52bddf27d762b5055d48d` (spec, failed after answer) and `ccc-plan:86d224dde723e99f67e25d2c` (control, manually parked with pending cancel). Campaign proof-certificate IDs remain `[]`. The earlier research-stage failure and intermittent native scanner behavior remain separately unresolved; this patch does not claim to fix them. Default plugin activation and the placeholder live-proof wrapper remain known limitations in the chronological reports.

## Custody and cleanup

The writer remains the dedicated request-to-code worktree. Primary main is untouched at `e723a6098d9cf5c7f08f66dfe3a300ea6803399a`, tracked-clean with unrelated untracked files preserved. Its local tracking comparison is ahead5/behind23 against the locally cached origin/main; no fetch or divergence repair was performed. All live-proof serve/PostgreSQL processes are stopped with evidence retained; no shared listener was killed. The104 inventoried worktrees are retained because clean ownership/removal eligibility has not been proven. No prune or deletion was performed. The disposable target's tracked files and refs remained unchanged; ignored daemon bookkeeping changed and is retained as evidence. Future trials need a post-serve/pre-admission inventory to distinguish daemon bookkeeping from planning effects.

This is a source repair and validation checkpoint, not request-to-code delivery acceptance. The next action is to close the reviewed/offline source checkpoint, then prepare the concrete repaired install; control settlement and the exhausted build gate remain separate blockers.
