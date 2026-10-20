# Live spec/control admission — 2026-10-20

Current successor: [the executed October20 proof](./live-proof-2026-10-20.md). Renewed digests were confirmed and admitted; spec/control then exposed actual failures. This file retains the preceding checkpoint.

Status: **BLOCKED before live model execution by the receipt time-budget gate.** The operator supplied the two exact digests and explicitly authorized the spec and control trials. Both confirmed receipts passed canonical receipt parsing. Actual installed CLI starts then refused with `CCC_PLANNING_PLANNING_FIT_INSUFFICIENT` because the remaining execution window could not satisfy the fixed minimum. No source or installed runtime was changed to clear that refusal.

This supplements [the October19 continuation report](./continuation-2026-10-19.md), which records the original charge, implemented modules, offline proof and earlier live failures. The original locked PRD, sole integration branch, three exact model pins, disposable-target boundary, V00–V05 and no-merge/no-dashboard gates remain unchanged.

## Exact current custody

- Sole source writer: `/Users/ryanpappal/03_CODE/ccc-fusion/.worktrees/request-to-code-v3`, branch `agent/request-to-code-v3`, clean starting HEAD `7311589aadf8266e2bfcb7c0dea867a3a9c6f319`.
- Tested source: `3c407d722c2551a040ea28fa9b25daa59db2c422`; canonical1418 passed51/51 groups,1410 assertions,0 failures/skips/non-loopback attempts; owned PostgreSQL teardown succeeded. Later source changes are documentation/evidence only.
- Installed build sourcea520; production bytes match97f. Full installed runtime manifest `96b2c011772f570050ff28874a59e9c13a8937a36c727ec1f4a72a8b65310b65` was reverified before and after these actual commands.
- Target `/private/tmp/ccc-planning-i2-20261019-clock-rescue-terminal/target` remains at B0 `6c804de51b70ec47a804d52ffafd8d7d60af6c1b`, tree `577199f03fd1c02fe38187b85e73708f4ba073a0`, branchmain, no remotes, clean. Ownership-marker SHA `8c84c289dc4bc2652462b25e55374b6c1a54a2e04674954d10f2ecf8fe9507db` matches.
- Project `proj_f299c2f25a974c94`; Node24.16.0 and pnpm10.33.0 rechecked.

## What the real CLI showed

Both commands used the installed `/private/tmp/ccc-planning-i2-20261019-clock-rescue-terminal/install/node_modules/.bin/fn` with `plan start --project proj_f299c2f25a974c94 --request-file <the bound request> --mode spec --budget-profile standard --authority-receipt <the human-confirmed receipt> --confirm-authority <the exact human-typed digest> --actor ryan-pappal --json`. Exact executable, arguments, output, timing and before/after inventories are committed in `.archive/custody-20261020/live-admission/confirmed-admission-refusal.json`.

| Trial | Exit | Elapsed | Result |
| --- | --- | --- | --- |
| Spec | 1 | 733ms | `CCC_PLANNING_PLANNING_FIT_INSUFFICIENT`; remaining2949609ms, required22800000ms. |
| Control | 1 | 734ms | Same refusal; remaining2948757ms, required22800000ms. |

The receipts were still inside their validity window, which ended at11:26am PDT. Admission independently requires twice the estimated critical path:3 preflight lineages,14 planning nodes and one heavy oracle check produce190 minutes estimated, so380 minutes (6h20m) must remain. Only about49 minutes remained when the approved receipts were presented. G0 refused before runtime/provider/project/qualification/admission effects. The supported CLI uses lazy dependencies, so no database startup was needed to observe this refusal.

Before/after snapshots match for target files, HEAD/branch/ref state, isolated HOME and scratch. The owned PostgreSQL postmaster.pid remained absent. No database or serve lane was started. No worker, product model request, planning run ID, oracle hash or campaign certificate was produced. Writing the confirmed authority files outside the target was the explicit authorized preparation, not a live admission.

The initial handoff showed the execution deadline but omitted its earlier admission cutoff. That presentation omission is corrected in the replacement handoff below. No clock, budget policy, runtime code, estimate, timeout or assertion was changed.

## Replacement receipts awaiting exact typed confirmation

The replacement drafts change only receipt IDs and time fields. A deterministic comparison proved all other fields identical to the previously approved bodies: same runtime, target, ownership, project, request bytes, source policy, three exact models, providers, loopback endpoint, standard profile,1536 planning calls,0 implementation calls,0 review/proof calls, forbidden escalation/metered fallback and no protected actions. Both replacement confirmation fields remain empty and files are canonical0444.

- Spec digest: `4e7fd025db0054b1cad57b50cdf59159784e78a76d0c06fca4c6e7b42ef9215a`.
- Control digest: `6db2b697074bc654b3b7f09a232690d3fe45c9ecb9459f74b3703b053b246b23`.
- Issued: October20,10:37:48am PDT (`2026-10-20T17:37:48.193Z`).
- **Admission cutoff: October20,4:17:48pm PDT** (`2026-10-20T23:17:48.193Z`); real execution needs additional margin before this cutoff.
- Execution deadline: October20,10:37:48pm PDT (`2026-10-21T05:37:48.193Z`).
- Receipt expiry: October22,10:37:48am PDT (`2026-10-22T17:37:48.193Z`); the earlier execution/admission limits still govern.

Exact replacement metadata: `/private/tmp/ccc-planning-i2-20261019-clock-rescue-terminal/evidence/live-20261020/prepared-authority-20261020.json`; canonical drafts are under that root's `authority/`. Both are read-only spec-mode runs. No new build authority exists. The old approved confirmation values are preserved as evidence and cannot authorize changed time fields under the existing authority contract.

## Current acceptance and next steps

V00 NOT PASSED; V01 PARTIAL (negative paths and now valid-receipt time-fit refusal observed; positive/idempotent start on the new image still pending); V02 has no new completed spec; V03 has no new active-control result; V04 remains blocked by the exhausted SafeExec checkout retry; V05/dashboard and main promotion remain blocked. **Campaign certificate IDs: `[]`.** Historical live spec failure, active-pause delay and intermittent native scanner risk are not erased by this admission check.

After the operator types both replacement digests, recheck time fit, target/owner/runtime/source parity and stopped owned database. Verify loopback50656 is free, restart only `/private/tmp/ccc-planning-i2-20261019-clock-rescue-terminal/pg`, record its new PID, then use the existing owned serve helper and installed CLI. Exercise duplicate spec admission, normal status/question display, answer/revision continuation and the separate active pause/resume/cancel trial. Stop on another authority, provider, confinement or ownership refusal. Do not weaken gates or silently renew receipts.

All task-owned services and queues remain stopped. Data/evidence and104 worktrees remain retained. Main and remote state were not mutated. No new worker or external consultant was spawned for this admission attempt. This is an honest blocked proof checkpoint, not a successful live spec/control proof.
