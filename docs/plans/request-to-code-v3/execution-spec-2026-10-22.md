# CCC-Fusion execution specification — 2026-10-22

Companion to the canonical PRD: vault `00_MAIN/01_ActiveProjects/_qualification/PRJ-ccc-fusion-PRD-2026-10-22.md` (journeys J01–J07, validators V01–V07). Evidence base: `assessment-2026-10-22.md` (same directory). This spec says *how* the next lane satisfies the PRD on the integration lineage (`agent/request-to-code-v3@c81cddb`). It grants no implementation, live-execution, push, merge, install, or deploy authority; each live step still needs its own exact receipt/operator gate.

## 1. Design principles (binding)

1. Reuse, do not rebuild: the integration planning core (12-stage host, FULL-v2 roles, ledger, confined tools), the `fn prd` atomic importer, campaign DAG substrate, and generic task lifecycle are retained. New work is additive around them; no second control plane, scheduler, or merger.
2. PostgreSQL remains the sole execution-state authority. New surfaces (dashboard, approval, greenfield) write through existing PG task/work-item/artifact ops; filesystem artifacts stay projections/inputs.
3. One journey, two surfaces: dashboard and CLI are two clients of the same run state machine and the same service functions. Neither surface gets private state or weaker safeguards.
4. Approval moves, receipts stay: plan-*content* approval becomes one operator approval over the Expanded PRD digest (J03). Protected-effect receipts (push/PR/merge/money/credentials/external) remain exact, immutable, and separate.
5. Fail closed, prove at the delivered interface: every phase ends at the phase-scoped validator slice named in the implementation plan, run through the installed candidate by a non-implementer. A `-part` slice is progress evidence only — it never satisfies the full PRD validator, never marks a journey GREEN, and the full validator must still run in the earliest phase where all of its prerequisites exist. Scripted-model tests are development aids, never validator substitutes.

## 2. Target flow

```
Dashboard intake  ──┐
                    ├─> Admission (verbatim PRD sealed, run anchor in PG)
fn plan intake    ──┘        │
                             v
  Planning stages (existing 12-stage host, FULL-v2 roles)
    preflight → intent ⇄ awaiting_intent (dashboard + CLI answer)
    → research (task-scoped allowlist) → design A/B → design-review
    → spec (Expanded PRD + requirement_map + technical_annex
            + complexity_worth + vision_fidelity records)
    → plan (task graph) → verifier (oracle bundle) → review → repair → spec_ready
                             │
                  OPERATOR APPROVAL (once, bound to Expanded PRD digest)
                             │
             ┌───────────────┴───────────────┐
     existing repo                    greenfield
     baseline rechecked               scaffold local repo + initial commit
             └───────────────┬───────────────┘
                    import bridge → atomic campaign import
                    → DAG build (confined writers, G7/G8)
                    → PR-READY resting state (branch + green checks + verdict)
Controls (pause/resume/cancel/restart) act on the same PG run at every stage.
```

## 3. Module changes (bounded; existing areas named, new files marked proposed)

### 3.1 Expanded PRD + judgment records (J02)
- Extend spec-stage outputs in `@fusion/core` planning types/policy (`packages/core/src/ccc-planning/types.ts`, `policy.ts`) and engine roles (`packages/engine/src/ccc-planning/roles.ts`): spec-author additionally emits a single human-readable `expanded_prd` document artifact (architecture, framework choices with alternatives, repo structure, ordered implementation steps, test/validation plan) whose bytes are the approval artifact.
- Add two record kinds beside existing `decision_record`: `complexity_worth` (considered addition, cost, disposition, evidence) required for every scope element not traced to a verbatim request quote, and `vision_fidelity` (asked behaviour added/dropped/changed, quote, disposition) required to be empty-or-explained at spec-ready. Spec-ready refuses while a blocking objection, unpriced untraced element, or unexplained fidelity delta remains (extends CONTRACT D47; deterministic validators in core, model proposes).
- Generalize research source policy from the frozen two-host I2 allowlist to a per-run declared allowlist (hosts + fetch/byte caps in the run envelope, every citation quote-checked as today). Defaults stay narrow; widening is per-run and recorded.

### 3.2 Approve-once gate (J03)
- New run transition `spec_ready → approved` recorded in PG as an operator-approval artifact binding: run id, revision, Expanded PRD digest, task-graph/oracle digests, target identity (existing: project + base commit + tree; greenfield: scaffold plan digest), envelope digest. Build admission re-derives and compares all digests at import time; any drift refuses before effect (same compare discipline as today's G0 checks, applied *after* planning).
- Dashboard approve/reject and CLI approve call the one core service. Rejection stores requested changes and returns the run to a new planning revision (existing revision machinery). Agent-relayed approval requires the operator-conveyed confirmation form settled in PRD OD-3; until then, CLI approve refuses to self-convey.
- Retire per-runtime envelope digests as plan-content approval UX (keep them where they bind *protected* execution release). Document the split in `docs/cli-reference.md`.

### 3.3 Dashboard journey surface + CLI normalization (J01, J06, J07)
- Dashboard (`packages/dashboard`): PRD submission form, run view (stage/artifacts/questions with answer controls, Expanded PRD reader with approve/reject, controls, PR-ready handoff panel), fed by new `createApiRoutes` registrars over the same core services as `fn plan` (respect F14: registrar/mount order is a tested contract; update `lazy-loaded-views-docs.test.ts` inventory with any import change; component-local styles with design tokens only). Existing held-task mutation guard stays.
- CLI (`packages/cli/src/commands/plan.ts`): canonical journey verbs `start|status|answer|approve|reject|pause|resume|cancel|artifacts` with `--json`; normalize documented spelling to `--question-id/--answer` while keeping `--decision/--value` aliases working (parent-verified aliasing at `plan.ts:139-140`); remove/implement the `build|budget` grammar stubs (today `CCC_PLANNING_COMMAND_NOT_SUPPORTED`) so help never advertises refusal-only verbs. `fn prd` stays campaign administration; docs state the split once (OD-1).

### 3.4 Control settlement (J06)
- Design first, in this order: bounded upstream terminal-acknowledgement for dispatched calls (timeout → explicit `outcome_unknown` record with an operator-visible resolution path, never silent success and never deletion-as-resolution), integrated with existing D45 order (cancel descendants → terminal flush → ownership release). Observable contract (mirrored in PRD V06 so the PRD stands alone): control acknowledgement ≤2,000 ms; pending is interim-only; success requires settlement, which in the controlled V06 fixture must complete ≤30 seconds after the last descendant terminal acknowledgement or operator-invoked unknown resolution. A run left indefinitely pending is a failed control outcome, not a pass. No cap/timeout widening to force green; same-signature failures twice stop and return to the operator.

### 3.5 PR-ready resting state (J04)
- New terminal campaign outcome `pr_ready` (dashboard + CLI + audit), with exactly the PRD Purpose definition: named non-main candidate branch over a recorded base, combined-tree proof rerun passed, G8 verdict accepted, checks enumerated, diff summary + evidence manifest attached, merge explicitly *not* performed. Without remote authorization the deliverable is the local branch + manifest bundle (greenfield: scaffold commit on the new `main`, implementation on its candidate branch). Push/PR-open remain off unless the run envelope carries frozen preauthorization rechecked by the (later) terminal delivery lane (OD-4).

### 3.6 Greenfield (J05)
- Admission target kind `greenfield`: operator names parent directory + repo name (no remote). After approval, a scaffold step (proposed core service) creates the directory, `git init`, and the Expanded-PRD-named skeleton/initial commit owned by the run; from that commit the existing-repo pipeline runs unchanged. Registry/disposable-target distinctions: greenfield repos are admitted real targets (not `owned_disposable` proof fixtures), so import/admission contracts gain the new kind explicitly rather than overloading the disposable profile.

### 3.7 Model policy
- Keep exact-identity pinning and live re-probe discipline. The three Oct 16 pins remain the default for the next live proofs (only regime with live evidence); pooling/escalation changes wait for OD-2 after attempt receipts from V02/V04. Adaptive/lean profiles stay unadmitted until then.

## 4. Verification requirements per phase

Behaviour changes follow RED (named failing behaviour) → GREEN (smallest requirement-closing change) → refit, exact-file Vitest first (`pnpm --filter @fusion/<package> exec vitest run <file> --silent=passed-only --reporter=dot`), PostgreSQL suites only against owned disposable instances with skips treated as unproven, then the phase-scoped PRD validator slice on the installed candidate (full validator only where the implementation plan schedules it; `-part` results are recorded as partial evidence, never as a validator pass). Unknown-surface regression: every shared-invariant fix proves every known calling path (dashboard + CLI + restart). Updates to `docs/testing.md` travel with any new surface/heavy-check path (named allowlist, no new constant sleep).

## 5. Explicitly unchanged

Atomic importer and its transaction witness; receipt algebra for protected effects; confinement/sandbox probes; denied-path/secret rules; port 4040 and shared-5432 prohibitions; generated instruction roots (pack CLI-demotion wording is routed to its source owners, not edited here); main-promotion and release gates.
