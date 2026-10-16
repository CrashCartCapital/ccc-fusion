# Locked PRD implementation checkpoint — 2026-10-16

Authority: `/Users/ryanpappal/01_VAULT/KnR-Vault/00_MAIN/02_Inbox/20261015-portfolio9/ccc-fusion/PRJ-HUM-CCCFusion-PRD-2026-10-16.md`, Decisions 1–2 and the operator's implementation request. The newer journeys and V00–V05 override older I2 deferrals. Work is confined to `agent/request-to-code-v3` in `.worktrees/request-to-code-v3`; primary `main` is not a writer or live build target.

## Execution order

1. Verify custody, archive the three unaccepted SF drafts, inventory worktrees, and reconcile the generated instructions from local main without hand editing them. Preserve unknown, dirty, open-PR and uniquely unpushed worktrees.
2. Assert Node 24.16.0 and pnpm 10.33.0, align Node type declarations with existing resolution, and prove native ABI and the real sealed sandbox before stage implementation.
3. Complete the sealed session factory, bounded research and citation checking, planning stages, oracle preparation and review using existing PostgreSQL/workflow/artifact ports. Keep source modules bounded. Every planning role remains read-only.
4. Add the native import/build/control bridge, confined writers and independent oracle/review gates. Build pause must settle owned descendants and release custody before acknowledging it. Resume must preserve durable effect identity.
5. Wire start admission and the native workflow runner. Reject invalid authority, budget and exact model pins before writes or worker effects. Expose current journey output without changing internal state semantics accidentally.
6. Install the exact committed candidate into disposable roots; prepare the live receipts and obtain the specific typed digest required by the existing receipt contract. Run live spec/build proofs and refusal/control exercises. Dashboard stays blocked until V01–V04 pass; main promotion stays blocked until both live proofs pass.

Native contract card meanings are retained: SF is the session factory; C6 is preflight/pin/degenerate-output handling; ST1/ST2 own the planning stages; VP owns oracle qualification; RV owns campaign reviews; IB2 owns import. The newer PRD's journey behavior is authoritative where its card labels or old I2 exclusions differ.

## Custody evidence

- Initial candidate: `405f2012ccff87ae112c55bc9dd15962c42aacb2`, initially clean, tracking origin with `0 0` divergence.
- Initial primary: `e723a6098d9cf5c7f08f66dfe3a300ea6803399a`; primary has unrelated untracked files and is retained untouched.
- Fetched origin/main: `d5fd9e87d09c70a96a1b2f3b1b5590dfa8489cfc`, already an ancestor of the candidate. Five local-main instruction commits were absent from the candidate (including `1cd34f24b`). Primary is 5 ahead / 23 behind origin/main; no primary divergence repair is authorized by this checkpoint.
- SF head `c6d042e8c06993247b3e6556412845c508ef34d4` is an ancestor of the candidate. Its three untracked drafts were moved into `.worktrees/r2c-sf/.archive/custody-20261016/`, preserving their relative paths and exact hashes in `.archive/custody-20261016/stray-files.json` in the candidate.
- `git worktree list --porcelain` reports 104 worktrees. Preview saved at `.archive/custody-20261016/worktrees-before.txt`. None pruned. Open PRs include 103, 79, 78, 50, 49; they are separate work and are not modified.

## Verification ledger

| Gate | Verdict | Current evidence |
| --- | --- | --- |
| Phase 0 | PASS (custody); cleanup retained | Drafts archived; 104-worktree preview and scoped dispositions saved. Gemini and independent Sol accepted the exact generated-only merge. Candidate merge `71f611fb6f7535970ce7abe31cb694772fd3070e` includes local main; all other worktrees retained (non-ancestor or archived draft custody). |
| Phase 1 | Native proof PASS; combined build pending | Exact runtime pins declared; native smoke **7/7**, CLI smoke and lint exit 0; separate real sandbox baseline **84/84**, zero skips. Fresh independent review passed the exact smoke/test hashes and verified all 3,268 existing lock records unchanged. Koffi 3.3.3 added as an exact smoke dev dependency with scripts disabled. |
| V00 | BLOCKED | CLI live delivery and proof certificate not yet observed. |
| V01 | NOT RUN | Start wiring still missing. |
| V02 / live spec | NOT RUN | Missing runtime path; no run ID or certificate exists. |
| V03 | NOT RUN | New build pause/resume requirement exceeds the older I2 implementation. |
| V04 / live build | NOT RUN | Missing runtime path; no run ID or certificate exists. |
| V05 / dashboard | BLOCKED | Deliberately gated behind V01–V04. |

## Commands observed

All commands run from the candidate unless explicitly qualified. Non-PG verification sets `PI_OFFLINE=1 FUSION_PG_TEST_SKIP=1`; shared PostgreSQL is never used.

```sh
git fetch origin --prune
git rev-list --left-right --count 'agent/request-to-code-v3@{upstream}...agent/request-to-code-v3'
# 0 0
node -v
# v24.16.0
pnpm -v
# 10.33.0
env PI_OFFLINE=1 FUSION_PG_TEST_SKIP=1 pnpm --filter @fusion/core build
env PI_OFFLINE=1 FUSION_PG_TEST_SKIP=1 pnpm --filter @fusion/engine build
# both exit 0
env PI_OFFLINE=1 FUSION_PG_TEST_SKIP=1 pnpm --filter @fusion/engine exec vitest run --project=engine-default src/__tests__/ccc-confined-shell.darwin.test.ts src/__tests__/ccc-toolchain-discovery.darwin.test.ts src/__tests__/ccc-shell-compat.darwin.test.ts --silent=passed-only --reporter=dot --reporter=json --outputFile=/Users/ryanpappal/03_CODE/ccc-fusion/.worktrees/request-to-code-v3/.archive/custody-20261016/confinement-baseline.json
# 3 files passed; 84 tests passed, 0 failed, 0 skipped; 107.20s; exit 0
```

## Resume boundary

No product model request, live build, main merge, remote mutation, global install or dashboard expansion has occurred. The approved product pool is exactly `glm/glm-5.3`, `glm/glm-5.3-flash`, `minimax/MiniMax-M3`. Live execution still requires the exact runtime-bound receipt and the operator-typed digest under the existing authority contract; do not fabricate confirmation from a generic implementation instruction.

## Phase 0 review disposition

Gemini (`gemini-3.8-flash-high`) accepted exact local-main reconciliation; a separate Sol review accepted and corrected the absent-commit count to five. Both were read-only. Adopted the count correction. `git diff --cached --exit-code e723a6098 -- AGENTS.md CLAUDE.md instruction-pack-manifest.json packs` exited 0 before the merge commit, proving the imported generated corpus exactly matched its source commit. The primary checkout and remote refs were not mutated. Native child routes were requested as Sol 6.1 at task-matched effort; effective identity was not independently observable.

## Phase 1 evidence

`PI_OFFLINE=1 FUSION_PG_TEST_SKIP=1 node --test scripts/__tests__/ccc-planning-runtime-smoke.test.mjs` passes 7/7 with zero skips; `node scripts/ccc-planning-runtime-smoke.mjs` exits 0. Both were repeated by the independent reviewer. Host and discovered Node are v24.16.0; discovered path is `/opt/homebrew/Cellar/node@24/24.16.0/bin/node`; pnpm is 10.33.0. Native SQLite adapter roundtrip, owned PTY marker/exit, and Koffi getpid pass. Wrong version tests prove refusal before native effects. Evidence: `/tmp/ccc-planning-runtime-phase1-WuQF3z/`, including red.log, pin-red.log, smoke-red.log, final-tests.log, final-smoke.log, hydration.log, lint.log and lock-delta.log. Koffi hydration used frozen-lockfile and ignore-scripts; no lifecycle script or rebuild ran.

Reviewed smoke SHA-256 `213cb15239c8ca97ddc9911d5b3a9a5974d500fcf9f7c2da272bced018c3b990`; test SHA-256 `c9d4ab09711fd91679aa32647300595b2f8087669ded7c389d5350c841659223`. Native smoke proves the host ABI; the separate 84-name suite proves sealed-clone/Seatbelt behavior. Neither proves a live product run.
