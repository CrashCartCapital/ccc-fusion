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
| V01 | Component proof only | Native start wiring and idempotency tests exist; installed admission walk-through remains NOT RUN. |
| V02 / live spec | NOT RUN | Native stages composed; no live run ID or oracle verdict exists. |
| V03 | Component proof only | Seven linked control PostgreSQL cases pass, including approval-park pause/resume; installed controls and answer-to-terminal proof remain NOT RUN. |
| V04 / live build | NOT RUN | Native writer/review/import paths implemented with integration repairs in progress; no live run ID or certificate exists. |
| V05 / dashboard | BLOCKED | Deliberately gated behind V01–V04. |

## Commands observed

All commands run from the candidate unless explicitly qualified. Non-PG verification sets `PI_OFFLINE=1 FUSION_PG_TEST_SKIP=1`. The intended PostgreSQL route is task-owned only; the incident below records an observed violation of that boundary.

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

## Phase 2 checkpoint (implementation in progress)

Last committed candidate is `bb8260f13d0e9ec652e521d61dbf65a4d3cc292c`, the six-file reviewed PostgreSQL test-target guard commit. Phase 2 product source remains uncommitted while native composition, import and semantic acceptance are joined; a passing child suite is not acceptance. No provider request, installed candidate, live run, certificate, dashboard change, main merge or remote mutation has occurred.

Component evidence includes SF 18 tests, C6 29 tests (including the 18-name repaired preflight/degenerate subset), front stages 19 PostgreSQL tests, back stages 18 PostgreSQL tests, VP 13 non-PG and 6 PostgreSQL tests, CL2 65 tests including 3 native PostgreSQL admission tests, WR 105 scoped regressions plus 20 closed-name checks, RV 9 PostgreSQL tests, native composition 15 offline tests and native import 13 PostgreSQL / 29 compiler tests. Counts overlap and must not be summed as distinct coverage. Full source typecheck now exits 0. The parent prompt/projection run passed 54 tests; parent new native prompt/publication seams each passed 2 tests. Parent RED/GREEN logs and hashes are copied to `.archive/custody-20261016/phase2-parent-proof/`. Final executable integration review is still open.

Read-only Gemini initially rejected the verifier prompt repair. Adopted its concrete findings: full verifier JSON example, required Taskfile, actual application replacement paths for controls, explicit role versions. The source-verifier prompt now requires the exact checked-citation JSON schema. Independent Sol passed SF and found two C6 defects; both were reproduced and repaired: native Pi `edits[]` shape and code-point window indexing for astral Unicode. A Gemini closure attempt was unavailable because its route exhausted quota; this is not review approval. Fresh local independent review is still required.

Gemini accepted the deterministic source projection design after verifying the temporal circularity of requiring early model prose to equal a later plan/oracle rendering. Model prose stays immutable; a new controller `source_projection` artifact binds exact semantic parent refs and rendered source digests into critic/adjudication/spec-ready closure. Rejected the consultant's claim that prose changes automatically change the proposal hash: the explicit parent closure supplies that binding because the renderer does not consume the prose.

### Open native boundaries

- The disposable native `git checkout --detach` action in VP preparation failed with exit 126. The helper had suppressed stderr and cleaned its scratch, so the exact gate reason/path suffix was not captured. That action was stopped and is **UNVERIFIED**; no retry, wrapper or equivalent HEAD-changing bypass is authorized. Spec preparation now uses read-only tree materialization. Build baseline's actual checkout remains unproven; tests intercept it explicitly and cannot count as native build acceptance.
- Bundling the same confined-shell source alone versus alongside Pi originally produced different profile hashes because material index 13 String-rendered renamed helpers. The repaired actual tsup configurations inject the digest of the exact frozen confined-shell and semantic-sandbox source bytes. Actual tsup RED/GREEN, five packaging tests, six emitted entries and two independent reviews pass. Diagnostic bytes are retained as `.mjs.txt` under the original packaging-probe directories. Installed seven-probe qualification and consumption still wait for the final candidate; any semantic-sandbox repair requires rebuilding this identity.
- Answers advance revision. Shared provenance permits narrowly bound original controller technical qualifications and actual operator answers while old model-derived roots stay fenced. Component answer-to-spec-ready closure passes; installed answer-to-terminal proof remains NOT RUN.
- The existing typed authority-digest requirement remains. Prepare a concrete installed candidate and receipt before asking the operator once; do not treat this implementation request as a typed receipt digest.

### Owned PostgreSQL fixture

Current task-owned PostgreSQL is running at loopback port **64471**, PID **91996**, data directory `/private/tmp/ccc-planning-implementation-pg-tIfHOz/pg`, binaries `/opt/homebrew/opt/postgresql@16/bin`. Ownership metadata: `.archive/custody-20261016/owned-postgres.json`. Both test URL bases are `postgresql://postgres@127.0.0.1:64471` (no database pathname); unset `FUSION_PG_TEST_SKIP` for the exact PostgreSQL suites. Never use shared port 5432 or reserved port 4040. Stop only this exact owned fixture after active tests finish.

### Current file leases and next work

Native composition, import, RV and controls are frozen for final integration review. The oracle cancellation worker owns verifier stage/preparation, the additive semantic-sandbox abort forwarding and related tests. The CLI grammar worker owns malformed run-ID refusal and related tests. Parent owns packaging, proof-inventory integration, combined verification, independent final-byte review, installed proof and operator authority handoff. Do not start dashboard work before V01–V04 pass.

### PostgreSQL route incident — shared-server cleanup UNVERIFIED

At `2026-10-16 10:02:17 America/Los_Angeles`, native stage composition invoked the back-stage test with wrong keys `FUSION_TEST_PG_BASE_URL` and `FUSION_PG_TEST_BASE_URL` instead of `FUSION_PG_TEST_URL_BASE`. The harness fell back to `localhost:5432`. Captured tool chunk `4c8651` names `fusion_schema_template_62140_goldenestworkerspizqqj` and `fusion_st2_62140_1_4zkbbg` on that server; command exited 1 after 5.79 seconds. Output does not prove their removal. Earlier claims of completed teardown are withdrawn. Shared-server cleanup is **UNVERIFIED**; no subsequent query or cleanup of port 5432 is authorized or performed. Application-data effects are not established by the captured evidence.

Exact offending command (do not replay): `env PI_OFFLINE=1 FUSION_TEST_PG_BASE_URL=postgres://postgres@127.0.0.1:64471 FUSION_PG_TEST_BASE_URL=postgres://postgres@127.0.0.1:64471 pnpm --filter @fusion/engine exec vitest run --project=engine-default src/__tests__/ccc-planning-stages-back.real-pg.test.ts -t 'newer spec-ready' --silent=passed-only --reporter=dot`.

The halt was lifted only for the exact owned 64471 fixture after the safety repair passed 60 fully mocked cases and two independent Sol reviews accepted the final bytes. Review caught and repaired multi-host URL routing, inherited libpq routing variables, changed configuration after import, and the global availability publisher's stale fallback. The publisher defect had its own valid RED followed by GREEN; neither reviewer used real PostgreSQL. The final publisher SHA-256 is `8d6e5e30245c03440f34e1054b5f57b87be60aac523858524cef9bb29643a661`; safety test SHA-256 is `d390a8d561002ca0aaa5cb92b35822afc8504659ebb074e24d716c50bba42f6a`.

Root then reverified `postmaster.pid`, process command and PID-owned listener. A scrubbed psql read on **64471 only** returned `/private/tmp/ccc-planning-implementation-pg-tIfHOz/pg|64471|127.0.0.1/32`. No query or cleanup of shared 5432 occurred. Explicit remote CI URLs remain supported; URL validation itself is not ownership proof.

### Recovery and packaging checkpoint

Independent controls review rejected three concrete defects: historical answer/technical provenance was excluded from completion; durable BF acceptance trusted hashes without native proof semantics; and an approval-parked workflow could not pause. Shared provenance and same-transaction acceptance repairs are being integrated. The narrow native approval-park pause repair passed its behavioral RED, then all 19 operator-control tests and all seven linked-control PostgreSQL tests on 64471. Resume keeps the anchor in `awaiting_execution_authority`; it never issues approval.

### Sealed startup and acceptance closure

Shared pure provenance and native acceptance now join the actual immutable documents, current native proof attempts, terminal review attempts, candidate, oracle and certificate. Both the durable BF transition and installed status reader use this validation. The public generic direct/Within state transition bypass was also closed before anchor or audit writes. Independent strong and adversarial review accepted that guard; the exact control file passed 43/43 on owned 64471. The new pure provenance/acceptance suite passed 16/16. These are component proofs.

Independent sandbox review found ambient Pi auth synchronization and instruction/skill discovery on the policy-bound startup path. The repair uses an empty in-memory public model collection containing only the admitted keyless pin, denied ambient auth context, frozen literal headers, in-memory settings and sealed resources without discovery. The actual outbound system prompt equals the recorded sealed bytes. Focused bootstrap/C2/writer tests passed 25/25, SF passed 18/18, and ordinary Pi compatibility passed 116/116 before the final policy-only refinements. Two independent reviews accepted the frozen startup bytes.

The adversary additionally found HTTP redirects could resend sealed requests to another endpoint. Real two-server 307/308 tests first observed one forwarded request for each redirect; setting `redirect: "error"` makes both observe zero forwarded requests. Adapter/bootstrap passed 21/21; strong review and an independent offline MockAgent adversary accepted the exact repair. No real provider was contacted. RED/GREEN logs and their hashes are retained in `.archive/custody-20261016/phase2-bootstrap-proof/`.

The final-success/pending-pause trap now parks the anchor while preserving the succeeded workflow and validates its native certificate on explicit resume, without requeueing work. Core BF passed 33/33 and both reviews accepted that stable core scope. The earlier record-to-first-read acknowledgment race was reproduced, then repaired by binding returned acknowledgment to the recorded request sequence. Engine controls pass 11/11; strong and independent adversarial reviews accept the final wrapper. Evidence is in `.archive/custody-20261016/phase2-terminal-pause-proof/`.

Actual `fn project add` creates local `.fusion` identity and memory. The disposable builder now excludes only `/.fusion/` through its fresh repository's `.git/info/exclude` before sealing B0. The exact four B0 files and G0 cleanliness guard remain unchanged. The new real-Git test accepts runtime metadata and still refuses untracked application source and tests; independent review passed all 34 AU4 cases.

`pnpm lint`, `pnpm typecheck`, `pnpm build` and `pnpm test:gate` exited 0 on this integration descendant. The normal gate retains its three pre-existing platform skips; they do not count toward zero-skip named planning proof. Closed inventory reconciliation passes all 49 Vitest command name sets (43 cards, 57 targeted / 51 offline commands; digest `68019397b288305efec7490bc894dd6289cfccd60c5b4a1dc1c490941e21d7c4`). The diagnostic packaging bundles were previewed, then reversibly renamed to `.mjs.txt` so retained generated evidence is not linted as source; no bytes were deleted.

The first 57-command canonical targeted sweep was stopped with SIGINT to its verified owned runner PID 63441 when final integration review identified missing G5 native-proof cancellation. Its explicit interrupted report is preserved at `/var/folders/m0/q5ny02wd0wd5lf0tt9w2jwqr0000gn/T/ccc-planning-proof-D7jE92/report.json`; it is not a passing proof. The repair must thread the stage's abort/descendant ownership into the existing native sandbox, stop the process before acknowledging cancellation and prevent later probes/publication. Another confirmed J03 defect is malformed run IDs reaching the store and exiting 1; the pure parser must instead emit PLAN_USAGE/2 with zero dependency calls. A stale native-context test fixture was corrected with actual artifact key/input metadata and passes 4/4; product validation was not weakened.

Installed qualification, actual live spec/build, operator-typed receipt confirmation and the previously blocked native checkout remain unproved. Dashboard stays blocked.

### Latest integration repair checkpoint

The malformed run-ID repair is closed: core grammar validation precedes actor/store access for all seven positional commands; 36 targeted tests, closed CL1 33/33 and seven independent direct-source probes pass. Control acknowledgment now takes `controlSeq` and `noop` only from the recorded request; the pending-versus-already-settled newer cancellation regression passes all 11 PostgreSQL tests, and both reviewers accept the final source hash `fe118a7596b4da8a5a616ef509f4fc3bfb0173656c96f82d32c5ed52c38f360d`.

The direct G5 abort chain is closed: exact stage signal, descendant ownership, preparation Git cancellation, zero pre-aborted spawn, no later probe/pass and awaited termination of a TERM-resistant native parent/sleeper pass the final whole oracle file 13/13. Strong and adversarial reviewers independently repeat that file with zero skips. Shared semantic-sandbox forwarding also has a 76-test owning-file pass and ST2 20/20; logs, exact names and source hashes are under `.archive/custody-20261016/phase2-cancellation-proof/`. Its broader runtime extension needs one warm repair: abort currently throws after durable dispatch but before settlement, leaving a `dispatched_unknown` proof and obstructing resume. The repair must flush observed nonpassing closure under a valid native fence before surfacing cancellation; stale custody must still fail closed. This is not yet accepted.

Clarification provenance also requires complete pipeline alignment. `answer-provenance-design.md` preserves all four canonical packet sources and original request bytes, adds bounded ordinary answer support files, separates artifact-JSON digest from extracted-text hash, and tracks quote/coverage identity per source. Independent design review accepts this existing extension point. Front stages pass 21/21 PostgreSQL tests; source/proposal/native-prompt/G4 checks pass 95/95; native compilation/proposal pass 36/36. The same validated answer refs must still be added to request-consuming research/design critics and G7/G8 explicit packets before final implementation review. No original request, core artifact schema, scheduler or authority envelope is broadened.

Packaging component tests initially missed tsup's real lifecycle: appending a plugin through `esbuildOptions` was too late. A real tsup build reproduced the missing source-identity macro substitution. Registering the plugin through top-level `esbuildPlugins` closes that reproduction; five packaging tests now pass, including emitted-byte inspection and runtime profile comparison across two actual tsup entry graphs. Fresh full CLI rebuild and independent final-byte review are still required. This does not yet prove installed seven-probe qualification, G0 cache consumption or live provider operation.

### Clarification pipeline closure

The answer-provenance implementation is frozen in `answer-provenance-final.json` (SHA-256 `3070ba16aea8cc10b78f165bbad5d5eb32e1f6006c3dffc0ae94cb26c3a7aa3a`). All 25 file hashes matched before and after two independent implementation reviews. The strong reviewer reran RV11 plus four offline files: 63 passing assertions, zero skips. The separate adversarial reviewer reran front-stage/RV PostgreSQL plus four offline files: 96 passing assertions, zero skips. Both accepted without P0–P2 findings. Gemini was quota-unavailable; separate Sol 6.1 high/max contexts supplied the required substitute, with effective routing UNKNOWN. The r2/r3 cases use actual answer transactions, explicit final-review answer inputs and native accepted certificates. Historical questions remain closure evidence only. This closes the source-scoped clarification repair; installed/live acceptance remains NOT RUN.

### Stopped-proof settlement closure

The frozen cancellation repair passed the whole semantic execution file (63), existing core proof-attempt PostgreSQL file (12) and new cancellation PostgreSQL file (4): 79/79, zero skips. Core/engine typecheck and scoped production lint passed. The receipt and copied RED/GREEN outputs are in `.archive/custody-20261016/phase2-cancellation-terminal-proof/receipt.json` (SHA-256 `897e8d016cd10bc4f7c50ec48f63199234dbda5e4b91a55335546e29203e80c2`). Independent strong and adversarial reviewers each reran the entire new four-case PostgreSQL file and accepted the exact frozen bytes. The atomic transaction locks the native workflow row before the proof row, validates current ownership and database-clock expiry, and repeats the fence in the terminal update. A late observed abort removes passing evidence. Native process exit precedes nonpassing terminal persistence, which precedes held state. Resume replays that failure without duplicate dispatch; an explicitly injected source repair produces a distinct successful identity. Materialization and graph repair in this fixture remain injected; full native graph continuation and installed/live acceptance remain UNVERIFIED.

### Outside-auditor recommendations — adjudicated against current source

The operator supplied an older auditor snapshot and requested confirmatory scrutiny plus convergence. All children have returned; no further workers will be spawned.

| Recommendation | Disposition | Current evidence / next proof |
| --- | --- | --- |
| Converge the three named writers and preserve the uncommitted integration | ADOPT | The old writers are finished; the latest clarification and cancellation repairs have both required independent reviews. Parent alone owns combined verification and checkpoint commit. |
| Export `CccPlanningLinkedWriterRoute`, align `AgentOptions.runAuditor`, fix the early/late projection seam | ADOPT goal; named APIs are stale | The writer derives its route from `openCccPlanningLinkedWriterAttempt` and exports a production compile-time equality proof against `CccProviderAttemptBoundRoute`; it uses the current `cccProviderAttemptBinding` API. Projection belongs to engine `source-projection.ts`/`packet.ts`, preserving early immutable prose while binding later deterministic sources and validated operator answers. Final workspace typecheck includes core, engine and CLI. |
| Wire real start, prove packaging identity and pre-touch refusal | ADOPT | `startRun` is wired to real admission. Remaining unsupported-command refusals are only the separate future `plan build`/`plan budget` verbs. Packaging has a real-tsup behavioral RED/GREEN and two independent accepted reviews; final rebuilt/installed qualification remains required. |
| Run offline proof on owned PostgreSQL 64471 and commit before live work | ADOPT with runner ownership correction | Direct package tests use verified owned PID 91996/64471. The canonical planning runner intentionally discards caller PostgreSQL settings and owns a fresh disposable cluster; preserve that isolation. Run targeted and offline proofs, then checkpoint on `agent/request-to-code-v3`. |
| Execute actual spec/build and controls, record V00–V05 without merging main | ADOPT | Use full exact pins `glm/glm-5.3`, `glm/glm-5.3-flash`, `minimax/MiniMax-M3`. The loopback catalog lists all three; no model request has run. Installed qualification, runtime-bound operator confirmation and the previously blocked native checkout remain gates. Dashboard and main remain blocked. |

Parent verification queue: `[Pueue #1347] pnpm lint` passed; `#1348 pnpm typecheck`, `#1349 pnpm build`, `#1350 pnpm test` (explicit owned 64471), `#1351 pnpm test:ccc-planning` and `#1352 pnpm verify:ccc-planning-offline` are dependent jobs in the task-owned serial group `ccc-r2c-20261016-final`. The default group remains paused; no unrelated task was resumed. The current declaration audit matches 1,570 name occurrences across all 57 names-closed command definitions, inventory SHA-256 `336fd3f2ef3544ad8f34617fdde4b8d78bd1c323a81129d161597d042e9b7271`; this is not execution proof.

### Combined checks and legacy fixture correction

The final combined `pnpm lint`, `pnpm typecheck`, `pnpm build` and `pnpm test` jobs all exited 0 (`#1347`–`#1350`). Workspace typecheck includes core, engine and CLI; all complete. `pnpm test` selected the documented bounded gate lane (`mode=gate reason=shared-infra-changed`), and its isolation guard reported no temporary leaks or live `.fusion` mutations. Full outputs and hashes are in `.archive/custody-20261016/final-combined-proof/normal-checks.json` and sibling logs.

The canonical targeted sweep finished all 57 commands, preserved its failed report, and stopped its owned PostgreSQL cleanly (`postgres.stopError: null`). Exactly two command groups failed: BF had one legacy fixture entering `awaiting_execution_authority` without the newly required state reason; P1 had 43 fixtures assuming the old ambient model bootstrap. The report is `final-combined-proof/targeted-initial-report.json`, original directory `/var/folders/m0/q5ny02wd0wd5lf0tt9w2jwqr0000gn/T/ccc-planning-proof-PKSkRN`. The dependent offline job `#1352` did not run.

Only three test files changed in response. The BF fixture now supplies `CCC_PLANNING_AWAITING_EXECUTION_AUTHORITY`. P1 fixtures explicitly disable sync and inject their controlled outbound streams at the current public model registry seam, preserving real sealed model registration. Their positive assertions now require exactly one selected provider and zero ambient runtime creation; the old assertion admitting the unrelated provider was incompatible with the locked confinement contract. The affected three-file P1 command passes 94/94; writer-caps plus campaign-outcome PostgreSQL pass 48/48 on owned 64471, all zero skips. Test names and inventory are unchanged. Production guards, source, timeouts and retry counts are unchanged by this fixture correction. The complete offline proof remains next; these focused passes do not turn the earlier failed canonical report into a pass.

### Canonical offline pass and actual CLI startup repair

`env -u FUSION_PG_TEST_SKIP PI_OFFLINE=1 pnpm verify:ccc-planning-offline` (`Pueue #1353`, 12:29:08–12:45:18 PDT) exited 0: **51/51 command groups, 1,385 passing assertions, zero skipped/failed names, zero non-loopback network attempts**. The runner stopped its own PostgreSQL (`stopError: null`). Its exact report is `.archive/custody-20261016/final-combined-proof/offline-before-cli-bootstrap-report.json` (SHA-256 `6f2e24fe9f4cfbc6f4d0542db1c294fcd5c72e461f314a600f1f7a0f0fc8205d`), originally `/var/folders/m0/q5ny02wd0wd5lf0tt9w2jwqr0000gn/T/ccc-planning-proof-IkCJLK/report.json`. It proves the frozen source before the following narrow startup change; it is not live acceptance.

An actual compiled-command check found invalid planning input still created an `fn-pkg-*` directory before admission. A new behavioral regression first failed on the temporary-package attempt. Planning now skips that ordinary-command bootstrap and local dotenv discovery; the published `fn`/`fusion` launcher clears ambient `PI_PACKAGE_DIR` before the bundle imports the external SDK. Ordinary startup remains covered by 81/81 tests. Full CL1 passes 34/34 with zero skips; CLI typecheck and scoped production lint exit 0, and the rebuilt CLI (`Pueue #1354`) exits 0. The exact source RED/GREEN, compatibility result and frozen four-file hashes are in `.archive/custody-20261016/phase2-cli-bootstrap-proof/`.

The actual rebuilt launcher was exercised through both published command symlinks in a neutral owned directory, with malformed inherited Pi metadata and synthetic `.env`/`.env.local` files. All ten cases pass: missing flags, invalid budget, malformed confirmation, malformed run ID (exit 2), and invalid receipt (exit 1). A filesystem observer recorded zero local environment reads and zero temporary package writes; HOME, temp directory and working-directory inventories were unchanged. `compiled-wrapper-green.json` records exact commands and outputs. Direct `node dist/bin.js` remains an internal entry without a pre-ESM ambient-metadata guarantee; operator acceptance uses the published launcher.

The exact manually owned PostgreSQL fixture at 64471 was stopped with `/opt/homebrew/opt/postgresql@16/bin/pg_ctl -D /private/tmp/ccc-planning-implementation-pg-tIfHOz/pg -m fast -w stop` after all direct tests finished (exit 0; `postmaster.pid` absent). No shared-server query or cleanup occurred. Nine owned diagnostic files were previewed and reversibly moved outside Git into `/private/tmp/ccc-r2c-retained-diagnostics-uy976pxk`; their exact paths and hashes are preserved in `retained-diagnostics.json`. No worktree or branch was pruned.

| Validation | Current verdict | Evidence boundary |
| --- | --- | --- |
| V00 | NOT OBSERVED | Installed request-to-code delivery is not yet demonstrated. |
| V01 | PARTIAL | Real start wiring, compile/build identity and actual launcher refusal pass; installed admitted start and idempotency still pending. |
| V02 | NOT RUN | No live spec run ID or terminal oracle exists. |
| V03 | PARTIAL | Real PostgreSQL control/answer/fencing tests pass; installed live pause/answer/resume/cancel still pending. |
| V04 | NOT RUN | No live build run ID or proof certificate exists; prior native checkout refusal remains UNVERIFIED. |
| V05 | BLOCKED | Dashboard work waits for V01–V04 terminal proofs. |

Next: checkpoint this reviewed candidate on `agent/request-to-code-v3`, install and qualify its exact package in a disposable external root, prepare runtime-bound authority drafts, then collect the operator-typed digest required by the existing receipt contract. No product provider request has run. Main remains untouched.

Both final startup reviewers accepted the same four source hashes. The strong reviewer independently reran CL1 (34/34, zero skips). The adversary drove the actual wrapper and observed PLAN_USAGE/2 with zero dotenv/metadata reads, temporary-package attempts or child calls. Its sole fetch trap was an embedded WASM `data:` read, adjudicated as an in-memory operation rather than outbound network. The broad tripwire classification failed; the product did not. No payload was copied into the repository. Exact review outcomes are in `phase2-cli-bootstrap-proof/review.json`; effective reviewer routing remains UNKNOWN.

Commit hygiene removed one surplus EOF blank line from the packaging identity helper; its five actual-build tests were rerun and pass with zero skips (`final-combined-proof/packaging-whitespace-green.json`). Captured raw logs retain their original whitespace and hashes. Production/source whitespace checks exclude those verbatim log artifacts.

### Installed package exposed help compatibility gap

Checkpoint commit `dd7b973b7318814f5bc02c3b85a386bf1f0418ff` preserved the combined implementation and evidence (306 paths; clean source). `env PI_OFFLINE=1 node scripts/ccc-planning-install-runtime.mjs /private/tmp/ccc-planning-i2-20261016-dd7b973b-spec/install` (`Pueue #1355`) built, packed and installed the CLI but exited 1 during receipt capture: `CCC_PLANNING_INSTALLED_RUNTIME_INVALID: planCommand: installed fn plan --help exited 2 (want 0) and fn plan exited 2 (want 2)`. No installed-runtime receipt was issued. The dependent offline job `#1356` did not run. The failed external root is retained unchanged.

The actual parser treated a first `--help` as a missing subcommand. A new source regression reproduced expected 0 / received 2 before the repair. Exactly one `--help` or `-h` now prints usage and returns 0 before dependencies; bare planning remains exit 2 and all other grammar follows the existing path. CL1 plus start admission passes 38/38, zero skips; exact CL1 name closure is 35/35. CLI typecheck, rebuild and scoped lint pass. Three rebuilt wrapper probes pass (`--help`/`-h`:0, bare plan:2). The existing strong reviewer accepts the delta; its focused source pass intentionally filtered 26 unrelated tests and does not count as the zero-skip command proof. Evidence and hashes are in `.archive/custody-20261016/phase2-cli-help-proof/`. Retry installation only from the new clean committed candidate into a fresh root. Live requests, run IDs and proof certificates remain absent.

### Committed runtime qualification and live authority

Candidate `4c94237a0ad1682a18b183bbb1904a762d95e186` (tree `754a56694ad60a6cfba1a93f382e8916da5186b0`) passed `env -u FUSION_PG_TEST_SKIP PI_OFFLINE=1 pnpm verify:ccc-planning-offline` on a clean committed tree (`Pueue #1358`, 13:03:00–13:15:49 PDT): **51/51 commands; 1,387 assertions; zero failed/skipped names; zero non-loopback attempts; owned PostgreSQL stopError null**. The exact report is `final-combined-proof/offline-committed-report.json` (SHA-256 `2e0a37012137b16075ce6a8b04f05978460ca4869432dcb9a7877665206320f1`); inventory `3448eb64904e617199e47872ffb60211ab7efeaff73094e765163206280f1b52`. The earlier failed targeted/blocked dependency reports remain historical failures, not overwritten passes.

`env PI_OFFLINE=1 node scripts/ccc-planning-install-runtime.mjs /private/tmp/ccc-planning-i2-20261016-4c94237a-terminal/install` (`Pueue #1357`, exit 0) issued the installed receipt. Actual installed dist manifest: `80dd387db1d08801228859232bfe7dc438399bc7bf38ee72924b10d8a0fea6c8`. The explicit scrubbed-environment `node scripts/ccc-planning-qualify-runtime.mjs /private/tmp/ccc-planning-i2-20261016-4c94237a-terminal` exited 0 with all seven native probes passing; its immutable 0444 cache SHA-256 is `268b5589c5ff44da0847b17f226d2c6cbbc95df68ef5e5eb813f6e37467863aa`. Installed Pi-AI is external 0.81.1, workspace patch not carried, and keepalive identity comes from the Fusion receipt adapter. These are installed runtime proofs, not campaign completion.

The canonical disposable-target command provisioned `/private/tmp/ccc-planning-i2-20261016-4c94237a-terminal/target`, B0 `dac8a5d68bc2466ad0ce46d2dda268ef3ea2151f`, and private PostgreSQL PID 95304 / port 58867 / database fusion. Actual installed `fn project add r2c-terminal-proof <target> --force` and `fn project list --json` exit 0; project is `proj_0119e46073ec4323`. Installed negative starts reject the unapproved model, forbidden action, invalid budget and tampered confirmation with exit 1; actual public codes are recorded in `installed-terminal-proof/installed-negative-admission.json`. The first negative probe mistakenly expected the internal tamper code; the correct public alias is G0_AUTHORITY_MISMATCH, with no product change. Owned PostgreSQL `project.ccc_planning_runs` remains 0 before/after; target status is empty and its only ref remains main at B0.

The documented scrubbed installed serve lane ran as Pueue #1359, PID 92035, verified loopback port 59812 with no auto-registration. It was stopped using its exact owned lane and reported zero remaining descendants. Full launch, CLI outputs, qualification and authority evidence are under `installed-terminal-proof/` and the external root's evidence directory. Primary main remains `e723a6098d9cf5c7f08f66dfe3a300ea6803399a`, tracked-clean; unrelated primary untracked material was retained.

The operator directly supplied all three prepared spec/build/cancel digests and authorized **one normal checkout retry**. Immutable receipts are materialized only with those exact human-supplied values; no reapproval is needed within their unchanged scope. The authorized `git checkout --detach dac8a5d68bc2466ad0ce46d2dda268ef3ea2151f` in the owned `tmp/checkout-custody-probe` returned 126. Its preserved stderr now establishes the cause: `safeexec: BLOCKED (no usable TTY; cannot prompt)`. The single retry is exhausted; no alternate binary, wrapper, equivalent HEAD-changing action or confirmation bypass is authorized. The clone and exact stdout/stderr remain intact. Build execution is BLOCKED on this concrete gate. Independent read-only live spec execution remains authorized and is next. No live run ID, oracle or campaign proof certificate exists yet.

### First installed live spec and exact-edit repair

The original installed candidate admitted the same spec twice as run `ccc-plan:22d2e7f17c794fab1a9ca2ae`, planning task `KB-001`, revision 1, in 2,544 and 2,388 ms. The first start had correctly refused runtime drift: normal plugin loading generated exactly two extra reload copies in installed dist. Official `fn plugin disable` for dependency-graph and grok-runtime in the owned project, then reversible archival of those exact copies, restored all original bytes. Runtime verification before and after restarted Pueue #1360 (PID 80403, 127.0.0.1:54556) returned the unchanged approved `80dd387db1d08801228859232bfe7dc438399bc7bf38ee72924b10d8a0fea6c8` digest. This is a bounded proof configuration; default plugin hot reload remains incompatible with immutable runtime identity.

Actual GLM Flash preflight observed `glm/glm-5.3-flash`: identity PASS, strict structured echo PASS, exact-edit FAIL `tool-arguments`. Three calls were charged and fully reconciled; MiniMax and GLM full were NOT OBSERVED. The run parked `blocked_provider` before intent, with no imports, writer attempts, oracle or proof certificate. Its immutable fidelity receipt is preserved in `installed-terminal-proof/spec-live-fidelity.json`. No arbitrary provider retry or alternate model was used.

Independent source review found the prompt requested a line replacement while the checker silently demanded exact `nonce=...` argument strings with no newline. The exact arguments of the live rejected call were not retained, so attributing that call specifically to the prompt defect remains UNVERIFIED. A RED test driven from the actual rendered prompt failed 3/12 before repair. The preflight-writer v2 prompt now renders the canonical SDK JSON object explicitly, once per input, and keeps strict argument equality and final-byte digest checks. The strengthened existing test uses real SDK edit preparation/execution and refuses nonce-only/newline variants even when they produce correct file bytes. Focused proof passes 38/38, zero skips; engine typecheck and scoped production lint exit 0 (the repository intentionally excludes test files from ESLint). Independent review accepts the three frozen hashes in `phase2-exact-edit-proof/review.json`. This source repair is not an installed live pass.

The installed CLI refused pause while admitted (no admitted-to-paused transition) and later while already provider-blocked; no successful live pause or answer is claimed. Resume succeeded in 984 ms; cancel in 865 ms; duplicate cancel in 871 ms, preserving control sequence 2 and `noop: true`. Final status was cancelled, revision 1, all three preflight calls reconciled. Exact commands and outputs are in `installed-terminal-proof/spec-live-settlement.json`. Serve #1360 stopped with zero descendants; exact private PostgreSQL PID 95304/58867 stopped with exit 0 and data retained. No shared database was queried.

| Validation | Latest observed verdict | Boundary |
| --- | --- | --- |
| V00 | NOT PASSED | No end-to-end request-to-code delivery or campaign certificate. |
| V01 | PASS on installed 4c94237a | Both valid starts same ID within 5 seconds; installed negative permissions/budget/model/tamper refuse before run creation. |
| V02 / live spec I1 (O1) | FAIL / cancelled | Preflight identity+echo pass; exact-edit fails; intent and terminal spec oracle never reached. |
| V03 | PARTIAL | Actual resume/cancel/duplicate-cancel under 2 seconds; successful live pause and answer/revision bump remain unproved. |
| V04 / live build I2 (O2) | BLOCKED | Authorized single normal checkout retry exhausted at SafeExec exit 126; no positive build or certificate. Native seven-probe confinement passes separately. |
| V05 | BLOCKED | Dashboard stays gated on terminal CLI proof. |

Next: checkpoint the narrow repair, install and qualify a fresh immutable runtime, and prepare its concrete authority receipt for operator typing. The old typed digests bind only the unchanged original runtime and cannot authorize the repaired package. The checkout refusal remains parked; no bypass, further retry, main merge or dashboard expansion.
