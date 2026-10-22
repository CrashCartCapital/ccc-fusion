# CCC-Fusion implementation plan — 2026-10-22

Implements PRD v3 (vault `PRJ-ccc-fusion-PRD-2026-10-22.md`) per `execution-spec-2026-10-22.md`, on the integration lineage. Read-only assessment: `assessment-2026-10-22.md`. **This plan does not authorize starting any phase.** Each phase needs its own task authority; every live step needs a fresh exact receipt/operator gate (prepared Oct 20 windows have passed; nothing here replays them). Stop limits per journey: 3 attempts, 2 identical failures → return to operator.

Custody for the lane: work in a sibling worktree under `/Users/ryanpappal/03_CODE/ccc-fusion-worktrees/<task>` on `agent/<task>` branched from the then-current integration head (record base SHA); primary `main` untouched; exact-path staging; coherent conventional commits with Fusion task trailers; no push/PR/merge by workers — terminal delivery only under separate frozen authority. This docs branch (`agent/prd-reset-2026-10-22@c81cddb` base) is documentation-only.

**Validator phasing (binding):** a `-part` label below is a scoped progress slice only. It never satisfies the full PRD validator and never marks a journey GREEN. Full validators run only where every prerequisite exists: V03 (full) and V06 (full) in Phase 3 after the checkout gate and live build exist; V07 (full) in Phase 5 after completed V04 and V05 runs exist. Earlier phases may not claim those validators or journeys passed.

## Phase 0 — Custody and contract decisions (blocks all)
- Settle PRD OD-1 (canonical CLI spelling) and OD-3 (approval conveyance) with the operator; record verbatim in the PRD decisions log. OD-2/OD-4 may stay open until their phases.
- Re-verify live runtime facts for the candidate (installed manifest, model identities/health via narrow probes, gateway) — remembered IDs from Oct 20 are stale evidence, not facts.
- Restore-or-replace decision for the missing v0.3 vault sources routed to their owner; do not block Phase 1 on it, do not cite v0.3 as inspected.
- Exit evidence: PRD changelog entries + a dated candidate/custody snapshot. No code changes.

## Phase 1 — Live spec completion and control settlement (J02, J06; validators V02 full, V06-planning-part)
1. Implement §3.4 control-settlement design (bounded terminal acknowledgement; `dispatched_unknown` resolution) with PG-armed tests proving refusal-before-completion semantics on every control path.
2. Add `expanded_prd`, `complexity_worth`, `vision_fidelity` artifacts + spec-ready refusal rules (§3.1); generalize research allowlist per run envelope.
3. Offline canonical proof on the exact tree; install to an owned root; prepare a **fresh** spec receipt (new operator confirmation required).
4. One live spec run on a disposable target to spec-ready (V02 full), then a **planning-run** control trial only: pause/cancel/restart during a long planning run (V06-planning-part). This slice does not exercise build control and cannot pass V06 or mark J06 GREEN.
- Exit evidence: checked `research_evidence`, oracle hash, Expanded PRD digest, V02 verdict plus explicitly partial V06-planning evidence appended to the PRD Status table. Dashboard/build/main remain gated on failure of this phase's scoped exit evidence.

## Phase 2 — Dashboard journey and approve-once mechanics (J01, J03 mechanics, J06/J07 surface slices; V01 full, V03-part, V06-surface-part, V07-part)
1. Approve-once transition + drift refusal (§3.2) with byte/base tamper tests on both surfaces.
2. Dashboard intake/run/answer/approve/control surface over shared core services (§3.3) + CLI normalization and stub-verb removal; docs/help made literal.
3. Phase-scoped validation only: V01 (full); V03-part = reject flow and byte/base-drift refusal before any dispatch, on both surfaces (no build dispatch is claimed or required in this phase); V06-surface-part = repeat the Phase 1 planning controls cross-surface (dashboard pause ↔ CLI resume and restart state agreement); V07-part = J01–J03 mechanics plus planning-control actions/retrieval CLI-only with dashboard agreement. **Full V03, V06, and V07 are not run in Phase 2**: their live-build and completed-run prerequisites do not exist until Phases 3–5.
- Exit evidence: intake/planning/approval-mechanics parity on the available surfaces; one approval binds the exact bytes and drift refuses. Build release, full control settlement during a build, and full J07 parity remain explicitly NOT PROVEN and not GREEN.

## Phase 3 — Confined build to PR-ready (J03 full release, J04, J06 full; V03 full, V04 full, V06 full, V07-build-part)
1. Resolve the exhausted checkout gate only through its own authorized path (SafeExec/human gate; no bypass, no workaround). No V03/V04/V06 attempt before this step succeeds under its own authority.
2. `pr_ready` resting state + handoff evidence (§3.5); coding-repair loop admitted for G7/G8 rejections inside existing repair epochs (was NOT RUN in I2).
3. Prove **V03 (full)** on a small disposable build (one approval, observation through the second independent dispatch or completion, drift/reject cases), then the live diamond build → **V04 (full)**. Then exactly one small real-repo run under its own receipt before any throughput/concurrency claims.
4. On a long-running disposable build, prove **V06 (full)** (mid-dispatch pause/cancel/settlement/restart), and retrieve the build run's complete operator-visible state CLI-only (**V07-build-part**; J07 is still not GREEN).
- Exit evidence: V03/V04/V06 verdicts, proof certificate, combined-tree rerun, validator cold-inspection. Writer-cap (11) adequacy measured from this run's receipts; adjust only on evidence.

## Phase 4 — Greenfield (J05; V05 full, V07-greenfield-part)
1. Greenfield admission kind + scaffold service (§3.6), local-only (no remotes).
2. V05 (full) on a tiny new tool PRD including the withheld external oracle and creation negatives; stack/structure fidelity checked against the approved Expanded PRD. Retrieve/control that greenfield run CLI-only as **V07-greenfield-part**.
- Exit evidence: new repo's local PR-ready bundle with green cold-run checks and full external-oracle pass; no unrequested remote. J07 remains not GREEN until full V07 in Phase 5.

## Phase 5 — Full parity, hardening, and promotion decision (all journeys; V07 full)
1. Caps/time-fit recalibration from completed-run receipts (including the 380-min floor behaviour and 14-vs-22-role counting: compute worst-case node counts); plugin-activation defect fixed or profile honestly re-scoped; stale-binary freshness guard for built-CLI tests.
2. Run **V07 (full)** — only now do completed V04 and V05 runs exist for it to inspect — plus bidirectional dashboard↔CLI agreement. Only a full V07 pass may mark J07 GREEN.
3. Full-candidate review (fresh independent final-byte review + any PRD validators needing reconfirmation on the exact promoted tree), then a **separate** operator decision on promoting the integration lineage toward main (terminal-agent rules; nothing in Phases 0–4 implies it).
- Deferred beyond this plan (PRD "Later" list): terminal merge/install lane, multi-repo, empirical learning, OpenCode benchmark/harness, concurrency ramps.

## Ready-to-use handoff (first implementation session)

Start at Phase 0. Read, in order: this repo's instruction packs (Fleet Reference: ccc-fusion + Fusion procedures — read gate is blocking), vault PRD v3, `assessment-2026-10-22.md`, `execution-spec-2026-10-22.md`, then the Oct 20 qualified checkpoint for exact candidate facts. First concrete actions: (1) ask the operator OD-1/OD-3 (recommendations in the PRD) and record answers verbatim; (2) snapshot candidate custody and re-probe runtime/model facts; (3) open the control-settlement design as the first implementation task. Do not start a live run, reuse any October receipt, relax any cap, touch primary main, or begin dashboard/build widening before Phase 1 live evidence exists.
