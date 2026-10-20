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

The owning GREEN checks passed88 engine assertions across five files and74 real-PostgreSQL assertions (52 control,22 front-stage), with0 skipped. Each PostgreSQL invocation created its own fresh cluster and stopped it in `finally`; these tests did not use the retained live-proof database. Node24.16.0 and pnpm10.33.0 were verified.

| Command | Observed result |
| --- | --- |
| `pnpm --filter @fusion/core typecheck` | Exit0 |
| `pnpm --filter @fusion/core build` | Exit0 |
| `pnpm --filter @fusion/engine typecheck` | Exit0 after core build |
| `pnpm --filter @fusion/engine build` | Exit0 |
| `pnpm --filter @runfusion/fusion typecheck` | Exit0 |
| `pnpm --filter @runfusion/fusion build` | Exit0 |
| `pnpm exec eslint` over the18 changed source/test/inventory files | Exit0 |
| Independent frozen-diff review | PENDING |
| `pnpm verify:ccc-planning-offline` on the committed repaired candidate | PENDING |

Only the four owning proof cards gained the10 actual regression names. Inventory:43 cards,57 targeted commands,51 offline commands,1420 exact names; SHA-256 `cdafa9e5adbadf96cf50ad3f231e76dcf94248de6d10b93960784cb3dcbcf695`. No group, hang bound, retry or timeout was expanded.

Evidence is in `.archive/custody-20261020/decision-context-repair/`: exact PostgreSQL command reports and raw logs, condensed engine RED/GREEN observations, verification argv/output and the frozen review diff. Setup mistakes are retained separately: missing psql/config, an unpublished input fixture, then a project-unbound fixture were setup failures, not behavioral RED. An initial engine typecheck saw stale core declaration output; core build resolved it. All final owning checks passed without weakening assertions.

## Exactly what still blocks the live proofs

| Proof | Remaining blocker and next prerequisite |
| --- | --- |
| Live spec I1 / V02 | The repaired source has not been installed or exercised end to end. The old installed image96b still contains the defect. Finish source validation/review, build a separate exact installed candidate, verify its full manifest and actual native confinement qualification, then obtain its exact runtime-bound typed receipt with the required6h20m admission headroom. Run a new disposable spec through answer, all planning/review stages, oracle and certificate. The old failed spec is terminal and cannot serve as the repaired proof. |
| Live control / V03 | The actual active-stream pause aborted a provider call without a terminal receipt, leaving `dispatched_unknown`. The existing D45/lost-connection contract correctly forbids completed pause/cancel settlement while that outcome is unknown. Local process closure alone cannot establish upstream completion. A compliant settlement design and its evidence are still required; the guard must not be weakened or the ledger fabricated. New code would also need validation and a newly bound installed trial. |
| Live build I2 / V04 | The authorized normal checkout retry already exited126: `safeexec: BLOCKED (no usable TTY; cannot prompt)`. That exact retry is exhausted. No further checkout or equivalent HEAD-changing workaround is authorized. Build also depends on the terminal planning prerequisites. |
| V00 / V05, dashboard and main | Both mandatory terminal proofs have not passed. No merge, release, dashboard promotion or global install is permitted. |

The previous live run IDs remain `ccc-plan:dfa52bddf27d762b5055d48d` (spec, failed after answer) and `ccc-plan:86d224dde723e99f67e25d2c` (control, manually parked with pending cancel). Campaign proof-certificate IDs remain `[]`. The earlier research-stage failure and intermittent native scanner behavior remain separately unresolved; this patch does not claim to fix them. Default plugin activation and the placeholder live-proof wrapper remain known limitations in the chronological reports.

## Custody and cleanup

The writer remains the dedicated request-to-code worktree. Primary main is untouched at `e723a6098d9cf5c7f08f66dfe3a300ea6803399a`, tracked-clean with unrelated untracked files preserved. Its local tracking comparison is ahead5/behind23 against the locally cached origin/main; no fetch or divergence repair was performed. All live-proof serve/PostgreSQL processes are stopped with evidence retained; no shared listener was killed. The104 inventoried worktrees are retained because clean ownership/removal eligibility has not been proven. No prune or deletion was performed. The disposable target's tracked files and refs remained unchanged; ignored daemon bookkeeping changed and is retained as evidence. Future trials need a post-serve/pre-admission inventory to distinguish daemon bookkeeping from planning effects.

This is a source repair and validation checkpoint, not request-to-code delivery acceptance. The next action is to close the reviewed/offline source checkpoint, then prepare the concrete repaired install; control settlement and the exhausted build gate remain separate blockers.
