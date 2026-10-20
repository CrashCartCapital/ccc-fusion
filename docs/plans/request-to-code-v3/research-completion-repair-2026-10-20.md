# Research completion repair — 2026-10-20

Status: source and installed qualification PASS; fresh live spec NOT RUN, awaiting human confirmation. See [the qualified research-completion candidate](./research-completion-qualified-2026-10-20.md). This is an amendment authorized by Ryan's request to fix the loop and reassess aggressive caps. It does not amend a consumed receipt or authorize a new live run.

## Evidence and diagnosis

Installed run `ccc-plan:ecc21d321d8e8e143de0813d` failed with `CCC_PLANNING_ITERATION_CAP` after 11 researcher calls, 41/1,536 planning calls overall. All 41 calls have committed terminal receipts. Two fetched citations exist, but no research evidence was submitted. The historical model's precise sequence of tool failures or decisions is unavailable: conversations were deliberately not retained. The failed run stays immutable.

Two source defects are independently inspectable: ordinary read/fetch turns consume the same 11-call limit described as initial plus feedback calls; and successful native artifact/verdict submission does not terminate the tool loop. Read-only work can exhaust its allowance before submission or continue consuming calls after useful output. Markdown prompts also refer to a schema supposedly named in the tool description, while that description does not name it.

## Bounded design and plan

1. Reproduce continued provider work after valid publication through Pi 0.81.1's real tool loop, with only provider responses scripted. Verify rejected publication cannot complete a session, and multi-output roles cannot complete prematurely.
2. End native roles only after their validated, durably published output set is complete. Intent accepts either a decision request or acceptance cases; specification/planner roles require their full output set; critics require their verdict. External cancellation and receipt failures still win.
3. Amend read-only session allowance to 30 actual model calls per attempt, matching the existing per-node budget estimate, with a PostgreSQL boundary test proving call 30 is admitted and call 31 refuses without spend. Preserve writer 11, preflight 3, three dispatch attempts, total allocations, deadlines, grants, source policy and repair limits. Include the new allowance in the policy digest.
4. Record bounded session summaries in existing run audit: issued tool names with success/error counts, provider reservations, published artifacts/verdicts and completion. Never record arguments, paths, content, arbitrary errors or conversations. Give markdown prompts the exact schema and research a finish-oriented instruction; version changed prompts.
5. Run focused tests, real PostgreSQL, affected package typecheck/build and canonical offline proof; obtain independent final-byte review. Update proof inventories and implementation documentation, commit exact paths on `agent/request-to-code-v3`.

Alternatives: raising every cap leaves the completion defect; retaining 11 leaves too little room for eight permitted fetches plus packet/repository inspection. Thirty is finite and uses the existing node estimate. It is a ceiling, not a success criterion or a reservation of 30 calls for every node. Run-level fit and phase ceilings remain authoritative across retries.

## Broader cap review

The relevant product layers are per-session calls, lineage attempts, run/phase allocations, research fetch/byte/access policy, repair/stagnation limits, session watchdogs, deadline admission and resource concurrency. Test-supervisor limits are separate from product execution limits. This repair changes the demonstrated read-only bottleneck; other limits need evidence of useful work being cut off before adjustment. In particular, writer 11 remains a candidate for reconsideration at its blocked live proof, not a claim of adequate capacity. No blanket numerical replacement, timeout widening or safety-boundary relaxation is planned.

## Gates and proof contract

RED must fail on continuation or the old call-12 refusal, not setup. GREEN must demonstrate durable publication ends the loop, invalid output remains rejected, and the new PostgreSQL ceiling still refuses before effects. Offline success is source qualification only. New installed qualification and an exact fresh human receipt are required before another live spec proof. Control, build, dashboard and main remain blocked. No checkout retry, worktree deletion, provider/configuration change, new worker or live target execution is authorized by this repair.

## Cap assessment across the relevant repository execution paths

| Limit | Current behavior | Decision and reason |
| --- | --- | --- |
| Read-only model calls per attempt | 11 previously; repaired candidate 30 | Change. The old ceiling counted ordinary tool turns as repair feedback. Thirty matches the node estimate; 14 fixed roles × 3 attempts × 30 plus 9 probes is 1,269 calls inside standard 1,536. Re-reviews and extra nodes still spend the same global allocation. |
| Linked build writer calls | 11 per attempt, 3 lineage attempts | Retain, adequacy UNPROVEN. Reassess with a real writer workload when the separate checkout/build gate is cleared. This repair does not silently enlarge build authority. |
| Preflight | 3 calls per attempt, nine required probe results | Retain. A tiny tool-fidelity contract, not exploratory research. |
| Run/phase calls | Standard spec 1,536; large spec 6,144; standard build 6,144 total; large build 24,576 total | Retain. The failed research run spent only 41 calls; global capacity was not the bottleneck. |
| Public research | 8 fetches/node; 24/run; 1 MiB/fetch; 16 MiB/run; exact HTTPS host/path allowlist | Retain. Only three fetches were used. These also bound exposure and resource use. |
| Repair/stagnation | 4 chunks in 1 epoch; 2 non-improving epochs | Retain. They were not reached. More retries do not fix repeated invalid completion. |
| Product session watchdog | 30 minutes planning/review, 60 minutes writer, 20 minutes heavy check | Retain. No watchdog fired in the failed research run. |
| Deadline and fit | Standard spec 12-hour window, conservative 6h20m initial fit; 30-second launch headroom | Retain for this repair. The admission minimum has caused earlier refusals and deserves later measurement against completed-stage timings. It is a forecast floor, distinct from runtime timeout. |
| General executor discovery | `executor.ts` scales guidance as max(4, ceil(2 × sqrt(remaining requests))), refusal at max(guidance+4, 2×guidance); at most 8 discovery continuations | Already workload-sensitive for admitted campaigns. Fallback 1/2 only without a persisted campaign request bound. Separate path; no evidence connects it to this research run. Keep it distinct from planning call accounting. |
| Test/verification supervisors | Scoped timeouts and worker/resource budgets documented in `docs/testing.md` | Retain. They prevent test hangs/OOM and are not product research budgets. No timeout, retry or worker increase was used to obtain a pass. |

Scope: these are the planning, linked-build and general campaign paths relevant to request-to-code delivery, plus verification. This is not a claim to have audited every numerical limit in every plugin or dashboard feature.

## Executed source proof

Evidence: `.archive/custody-20261020/research-completion-repair/commands.json` records exact commands, Pueue outcomes and log hashes. `postgres-red-report.json` and `postgres-green-report.json` bind fresh owned PostgreSQL instances; both stopped normally and neither used shared ports.

- **RED:** Pueue1475 reproduced research 14 vs expected 13 reservations, planner 4 vs 3, critic 2 vs 1 through the actual Pi loop. Pueue1474's PostgreSQL test refused `pi-stream:12` under the old 11-call limit.
- **GREEN:** Pueue1485 passes 63/63 checks across session factory, submission/verdict tools, prompts and native publication. Research performs 12 reads and publishes on call 13 without a follow-up provider reservation. Rejected submissions remain repairable, all required outputs must be present, mixed batches cannot reserve more work after publication, and external cancellation still refuses the run. Pueue1481 passes 34/34 core policy checks. Pueue1477 passes all 34 PostgreSQL ledger checks, including call 30 admission and call 31 refusal without extra spend or reservation; isolated port56567 stopped normally.
- **REFACTOR:** Pueue1492 passes the full session-factory file after moving progress initialization to a constant using admitted tool names. Pueue1491 scoped production ESLint exits0. Repository policy excludes test files from ESLint; the earlier attempt including them emitted ignore warnings and one corrected prefer-const error.
- Core typecheck1482, CLI typecheck1484, rebuilt engine typecheck1487 and core/engine/CLI builds1486/1488/1489 exit0. Engine's first typecheck1483 ran before new core declarations were built and refused the newly exported constant; it passed after rebuilding core. Final engine build1493 exits0 after the refactor; canonical qualification remains required.

Early test-harness failures remain preserved:1473 lacked the researcher's issued citation/fetch tools;1479's multi-output fake used a MiniMax terminal receipt for a GLM planner;1480 rejected the scripted stream-factory promise instead of emitting Pi's native error event, causing an unhandled error and timeout. The corrected harness issues real research tools, derives exact route identity from the admitted binding, and represents dispatch refusal through an error stream/state. Timeouts and assertions were not widened or weakened. These failures are not evidence of live product completion.

## Known limits and next steps

The historical researcher's reason for never submitting remains UNVERIFIED. The source repair proves concrete completion/accounting defects and improves the next run's diagnostics; only a new installed live spec can establish that research and the rest of the product finish with the real approved models. Source-only progress does not change V02 FAIL or V03 PARTIAL from the last live run. No new run or proof certificate has been created.

Next: final-byte independent review, clean commit, canonical offline proof, repaired offline install and seven native sandbox probes. A fresh spec authority receipt must bind the changed runtime, policy and prompt/tool digests before any live execution. Do not reuse consumed receipt `0e338b2d...`; do not reset the failed run. Control is separately gated; build checkout retry authority remains exhausted; dashboard and main remain blocked.

## Final qualification checkpoint

Product commit `a976edbfab5479f45b4f3b27126a7307f8d16746` passed canonical Pueue1494: all 51 groups and 1,425 checks, zero failures, skips or non-loopback attempts, clean committed tree and owned PostgreSQL `stopError:null`. Independent Gemini3.8 Flash High accepted the final diff and verified all 14 hashes. Fresh offline installation1497 and seven-probe qualification1498 passed at `/private/tmp/ccc-planning-i2-20261020-research-clean-0GRUTd`; runtime manifest `725b8b60`. Four actual installed invalid starts refused in 721/698/702/701ms with unchanged inventories/refs and zero run/task/effect-turn rows. PostgreSQL55666/60041 is stopped and data retained. The first preparation-order refusal and existing plugin-loader defect are disclosed in the qualified report.

The fresh spec draft digest is `52309c0b87c5edd70f8e1f35304069af9b009afb0e6b02dc597d574aaae5e4d0`, with empty confirmation, standard 1,536 planning calls and zero implementation/build-review calls. Admission cutoff: October20 at 8:37:38pm PDT; deadline: October21 at 2:57:38am PDT. No new live run or certificate exists. Control, build, dashboard and main gates remain blocked. Earlier in-progress statements above are chronological records, superseded by this checkpoint.
