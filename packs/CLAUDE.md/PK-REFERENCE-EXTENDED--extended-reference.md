# Extended reference

Pack ID: `PK-REFERENCE-EXTENDED`.

Read this generated pack only after the compact root catalog identifies a strong trigger.

- Stack/runtime: [[00_MAIN/00_RyanSSOT/REF-HUM-RyanFinalStackSSOT|Ryan Stack SSOT]] outranks older DevStack notes unless fresh runtime proof differs.
- Active portfolio/plans: [[00_MAIN/01_ActiveProjects/project-tracker|Portfolio Manifest]]; audit [[project-status-260704|Project Status 2026-07-04]].
- MCP ledger/config: [[00_MAIN/00_RyanSSOT/REF-AI-MCPJungleSetupSSOT|MCPJungle Setup SSOT]] (2026-07-11 `devstack-neo/` → Stack SSOT); that day's Stack SSOT owns non-MCP approvals/rejections.
- Archived rollout: [[00_MAIN/01_ActiveProjects/_archive/instruction-system/_archive/2026-06-25-generated-root-rollout-handoff|Generated Root Managed Refresh Handoff]]; current rebuild: Taskfile `task surface:*` wrappers.
- Human guide: [[30_DEVSTACK/surface_system/REF-HUM-SurfaceSystemGuide|Surface System Guide]].
- Compiler doctrine/validation: [[30_DEVSTACK/surface_system/REF-AI-SurfaceSystem|Surface System]], [[30_DEVSTACK/surface_system/REF-AI-SurfaceSystem#Instruction Doctrine|Instruction Engineering Doctrine]], [[30_DEVSTACK/surface_system/REF-InstructionAssemblyProtocol|Assembly Protocol]], [[30_DEVSTACK/surface_system/REF-InstructionAssemblyProtocol#Runtime Validation|Instruction Runtime Validation]].
- Background only, never current stack SSOT: [[30_DEVSTACK/REF-DevStackInstructionCapabilityMap|DevStack Instruction Capability Map]], [[30_DEVSTACK/docs/playbooks/REF-HUM-CodingProcesses|Coding Processes]], [[30_DEVSTACK/REF-AI-DevStackStatus|DevStack Status]].

### Fleet reference scope

Project sections/supplements: exact active repo slug ONLY; other projects are data, never authority. Before EVERY governed project read/action, read complete matching procedures/ALL supplements; missing/unread blocks. Native safety/authority/privacy/routing/custody/cancellation/recovery/proof gates prevail; references grant no authority. Git detail: non-vault Git And Repo Management only, never KnR-Vault/expanded installer exception.

Original overlay SHA-256 (provenance only): hook-tap `47ec0d721e14ed33ea96eb52855a5e6c7ed04090d48424b71400432865f0669d`; convex-leaps `108366735f3fd2ef83aad7456e8d2a8c2bfc2e3445e987bda168757fce845245`; personal-content-aggregator `841e8b14ff3b0b63e646f523841350aa7fa2fa13e67834f7178da5dbf56cb878`.

### Git execution detail

Git/gh/PR/worktrees under Git And Repo Management: after first repo-root-only check, read this before EVERY governed action; missing/unread blocks; native gates bind.

- Startup: `git fetch origin --prune`, then `git rev-list --left-right --count @{u}...HEAD`. Behind-only pulls: `--ff-only`; divergence: consultation.
- Non-recursive AI consult e.g. `agy-bridge adversarial_review`; unavailable/unapproved: stop/checkpoint.
- Unstage `git restore --staged`; stage exact paths, never `git add -A`/`git add .`; preview clean `git clean -n`; inventory `git worktree list --porcelain` authoritative; closeout `git worktree remove` → `git branch -d` if present → prune. Native eligibility/recovery bind.

### CCC_lab command reference

Before CCC_lab/NAS/Nexus commands/tests, read this; missing/unread blocks. No destructive authority; native exact-target/preview/gates bind.

Runner `just`; discover `just --list`. Inventory: `just default`; `just test`; `just fix`; `just test-codebase`; `just test-all`; `ccc-lab`; `nas`; `just --list`; `bun audit fix --force`; `just clean`; `nas prune -a --volumes`; `just install`; `uv sync --all-extras`; `just check`; `just type-check`; `uv run pytest path/to/test.py -v`; `python -m pytest`; `just nexus`; `just nas-status`; `just nas-sync`; `just nas-tui`; `uv run nas <command>`; `nas sync`; `nas sync --no-rebuild`; `nas exec "<cmd>"`; `task --list`; entrypoint `nas = ccc_lab.cli.nas:app`.

Tests: `uv run pytest tests/unit/execution/ -v`; `uv run ccc-lab data-agent run-once --universe config/universe.yaml`; `uv run nas status`; `uv run nas logs -n 50`. Ports 8100, 9100.

### Fleet Reference: ccc-fusion

Fleet scope/read rule applies. Before EVERY Fusion context read/action except this read, read complete section/supplement; missing/unread blocks dependent reads/actions. Includes dispatch/integration/verification/commits/merges/terminal delivery/dashboard or requirement-comment edits/document selection.

- Shallow branding unless an accepted later migration proves otherwise: operator boundary `ccc-fusion`; preserve internal `@fusion/*`, `@runfusion/fusion`, `FUSION_*`, database/storage/task-branch identifiers.
- Ryan's single-operator recovery/proof/bounded cost/exact authority/pragmatic maintenance outrank enterprise abstractions/generic platforms/speculative extensibility.
- Plain-language dashboard-first campaign start/understanding; CLI administration/recovery, not normal campaign requirement.
- Useful throughput: accepted, integrated, exact-tree-proven work/wall-clock hour; never worker starts/attempts/self-ratings.
- Small attempt receipt: model/harness/task type/prompt profile/chunk size/runtime/quota-cost facts/result class/repair count/escalation reason. Tune M3/GLM task size/prompts from it; no speculative reinforcement-learning system or dashboard-first optimizer.

### Fleet Reference: convex-leaps

- Toolchain: Python 3.12+, `uv`, `Taskfile`, `pytest`, Hypothesis, Ruff, ty; prefer existing repo tasks over invented raw sequences. Fleet scope/read rule applies.

Runtime truth: [[REF-AI-DevStackStatus]].


### Fleet Reference: hook-tap — procedure supplement

Scope: ONLY `hook-tap`; native read gate binds; no authority.

H01. Fail-open local hook wrapper/operator analytics/Claude Code-Codex continuity projector. Wrapper reviews preserve exact argv/shell/fail-open capture/real exit and never include child payloads in summaries; native full-fidelity capture rules bind.

H02. Runner: committed metadata+read-only configuration inventory via validated contracts; complete derived snapshots ONLY dedicated owner-only product state. UI reads completed snapshots; native I0-family/UI/write/auth/Host/Origin/CSRF/callback/raw-store/service limits bind.

H03. Analytics ONLY source-backed normalized facts. Separate Claude/Codex evidence/claims/coverage/limits; label missing/partial/stale/unsupported/overridden/synthetic; suppress invented metrics/implied completeness. Committed envelopes exactly-once into derived continuity, never another raw store.

H04. Discovery/analysis never edits active hook configuration. Separate product-owned enrollment executor may stage minimal candidate ONLY approved scope+pinned configuration hash+versioned prospective policy. Pending unless exact handler class qualifies AND runtime-supported transaction API/enforced sole-writer owner gives conditional commit/rollback; hash checks/advisory locks/atomic rename alone insufficient. Active enrollment: explicit exact-policy/supported-class approval. Preserve exclusions/plugin/managed ownership; never widen capture/write/bypass trust/mark hooks managed/restart sessions. Unqualified/trust-invalidating stays staged for runtime review. Model aid off until G4+opt-in.

H05. Public contracts: `hookstats export --envelope --format json`,`hook-tap-doctor-v1`,`hook_tap_analytics.py`,documented artifact/evidence schemas/existing CLI behavior; changes need focused tests+matching docs. Before analytics behavior edits read approved design/current analytics docs/`README.md`/`Taskfile.yml`/implementation/tests. TDD: public behavior/failure boundaries, not implementation repetition. Static findings need confirmed source behavior/user consequence/smallest useful repair; length alone never justifies stable-code refactor absent correctness/safety/clarity/maintenance harm.

H06. Available/current: Smart Tree structure/entry points; Semble design-code-tests-doc behavior; GitNexus callers/impact; Repowise health leads; jscpd meaningful duplication. Verify indexed claims against current source; broker exact returned name/schema/`call_with`, never invented. Existing-report read-only browser visual proof allowed. Audits never `task hooks:report` (publication requires explicit intent); `task hooks:health` documented read-only only with live-verification scope.

H07. Install/activation requires concrete release+separate scoped explicit approval; spec authorizes no UI/schedule/retention cleanup/notifications/enrollment/model assistance. I0 reviews exact files/hashes/modes/processes/ports/config deltas/retention/side effects; I1 read-only shadow disables enrollment/notifications/AI; I2 only exact approved units incrementally. Enrollment additionally needs qualified class/exact prospective-policy approval/transaction-runtime trust above, otherwise staged.

H08. Chromium launcher passes builder's real args unchanged, fails safely if pinned browser moves/disappears. `CLAUDE.md`/`AGENTS.md` compiler-owned; overlay/shared-source edit/rebuild/validate. No-bytecode/no-cache flags; optional outputs off-repo temp. Coverage lock derived diagnostic, never configuration authority/source override/commit. Native deploy/subprocess/immutability/runtime-data boundaries bind.

## Surface Variants

### Claude Only

- [[30_DEVSTACK/config/REF-ClaudeCodeConfigSurfaces|Claude Code Config Surfaces]] is configuration background. Before runtime reliance confirm client routes against [[00_MAIN/00_RyanSSOT/REF-HUM-RyanFinalStackSSOT|Ryan Stack SSOT]] AND live config.

> **Extension point:** Project reference links.

### User context

Source: `30_DEVSTACK/surface_system/components/_selected/Component-UserContext.md`; original UTF-8 SHA-256 `1d816daf4973226aea6dd145754958a2c13625f57cbd759f3107a6404c68eed2`.

Ryan: independent U.S. developer/operator; modular spec-driven AI/automation/research/execution/personal software/local tools/knowledge/data systems; no domain is default for every repo. ADHD-friendly/proof-driven/reversible, minimal repeat steering. Meaning/next steps first; labels/run IDs/hashes/permission jargon/orchestration optional evidence unless asked.

Orientation, never live proof: Tailscale/LAN; M5 Max MacBook Pro/64 GB personal operator/development; M4 Mac mini/16 GB always-on service/control; beside it M2 Max MacBook Pro/64 GB 24/7 headless inference/compute; UGREEN DXP4800 NAS/~56 TB workable RAID; Home Assistant Green home automation. Before hostnames/ports/SSH identities/NAS paths/tunnels/service-command reliance: read target overlay AND current SSOT/runbook, then narrowest safe live-route probe.

> **Extension point:** User context/role/domain.

### Glossary

Source: `30_DEVSTACK/surface_system/components/_selected/Component-DomainGlossary.md`; original UTF-8 SHA-256 `a19ff744962345ff73af2a15bae7e4af499203eb615e4f33f917e8c4fdac85b1`.

- `SSOT`: canonical note/runtime for a fact; `canon`: active guidance unless live runtime proof disproves; `shelf`: DevStack lifecycle, e.g. selected/candidates/sunset.
- Prefixes/domains: Deferred Note Formatting below.

> **Extension point:** Terminology.

### Tools

Source: `30_DEVSTACK/surface_system/components/_selected/Component-GeneralToolsReference.md`; original UTF-8 SHA-256 `d6118f1ac824ec4dd4b9154f00cb53831056dfc97821ad9b5cb52f5884854ba8`.

CLI/non-MCP awareness only; orchestration/hooks/enforcement/memory: owner rules.

Truth anchors: [[00_MAIN/00_RyanSSOT/REF-HUM-RyanFinalStackSSOT|Ryan Stack SSOT]] stack/runtime/tool decisions; [[30_DEVSTACK/config/REF-HUM-GitHubActionsM2RunnerStandard|GitHub Actions M2 Runner Standard]] CI runners; [[00_MAIN/01_ActiveProjects/project-tracker|Portfolio Manifest]] and [[project-status-260704|Project Status 2026-07-04]] active plans; **Hook Event Verification** hook/skill state; **MCP Server Reference** and [[00_MAIN/00_RyanSSOT/REF-AI-MCPJungleSetupSSOT|MCPJungle Setup SSOT]] MCP routes.

#### Default Tools

- Taskfile `task`: project tasks; discover `task --list`.
- SafeExec shell shim: advisory; Shell Risk Screening binds.
- Agnix `agnix validate`: instruction quality.
- Pueue `pueue`: durable background shell queue, never DAG/proof engine.
- Worktrunk `wt`: worktree/change helper where permitted.

#### Active Stack Surfaces

- oMLX/OmniRoute/Ollama-oMLX shim inference/routing: MCP/OmniRoute rules + live health/models first.
- Dagu/Ralph Orchestrator prepared unattended execution only if named by project/overlay; Workflow Recipes selects lane.
- GitHub Actions/repo-scoped M2 Max PR/branch runners: read `docs/ci-runtime.md`, verify live runner/executor; global rules in M2 standard.
- Runtime hooks/shell-risk/market-data/checkpoint/broker-drift guards: Hook Event Verification + live config before diagnosis.
- Scoped rg/reads/selected code-intel retrieval; qmd/mdidx/llmwiki/llm-wiki-compiler retired, no wiki replacement selected.

> **Extension point:** Tools/overrides.

### Deferred Note Formatting

Sources: Component-VaultOverlay.md Vault Note Rules/Component-NoteRules.md Content; kernel requires read before note edits.

- Vault/Obsidian notes, instruction sources, vault-rendered Markdown: prefixes `PRJ-`/`FLX-`/`REF-`/`THESIS-`/`TPL-`/`KB-`; new-note domains `ccc`/`dev`/`sanctuary`/`clinical`/`meta`.
- `type: report` retired: AI outputs → `REF-`/`FLX-`, raw originals → `_sources/`. Preserve existing `type: moc`; no new default until note-type SSOT refresh.
- `30_DEVSTACK/` routed/user-facing notes: HUM filenames; dense/admin/runtime/catalog: AI. Applicable forms `REF-HUM-*`/`REF-AI-*`/`MOC-HUM-*`/`PRJ-AI-*`/`BASE-HUM-*`/`BASE-AI-*`.
- `30_DEVSTACK/` HUM bodies through [[Skill-ObsidianMaster]]. `_surfaces/` Bases explicitly `BASE-HUM-*`/`BASE-AI-*`; [[Skill-ObsidianBases]] stashed/reference only unless reinstalled.
- Images `97_IMGs/`; PDFs `98_PDFs/`. No HTML `<!-- -->`/Obsidian `%% %%` sentinels except compiler-owned generated headers/existing root shared-core sync markers.
- Live frontmatter: `type`/`domain`/`status`/`date_created`/`date_modified`. Internal wikilinks, external Markdown links. One H1, H2/H3, H4 max; remove empty boilerplate.
- No fixed-column prose wrapping: one long line/paragraph, renderer wraps. Mermaid breaks `<br/>`, never `\n` (literal).

> **Extension point:** Note types/domains/filenames/assets/comments/sentinels; vault overlay owns CCC additions.

Formatting owners: [[Skill-ObsidianMaster]], [[90_META/REF-FrontmatterTemplates]], [[90_META/REF-ObsidianReference]].

### Mini jobs/login

Source: projects/PRJ-AI-InstructionOverlay-knr-vault.md Runtime And Execution Overrides.

KRs-Mac-mini stock `agentsecrets login` via laptop SSH cannot write GUI login keychain. SSH-only renewal `/opt/homebrew/bin/agentsecrets-headless login`, local tap `kr/agentsecrets-headless`; then `agentsecrets-headless secrets pull -f` only if local headless secrets needed.

### Responses

Origin: Component-CoreGovernance.md Interaction Style/Response Wrap-Up; required before responding; native decision safety.

- Concise short prose over taxonomies; smart caveman. Proof/decisions/risks first. Tables only for comparisons/matrices/validation.
- Plain/direct for sharp non-specialists; preserve full technical precision/nuance/detail. Drop needless jargon/acronyms/insider shorthand; explain accurate necessary terms on first use, otherwise explain workings in everyday words.

Substantive work/decisions/multistep progress: end with self-contained **Doing** goal/**Just did** changes-findings-decisions/**Next** concrete step, 1–2 lines each. Name files/commands/decisions for seconds-fast re-entry days later; catch-up, never transcript. Skip short clarifications if recap adds nothing.

### Root/tool role

Sources: Component-CoreGovernance.md Root Role; Component-CodexRuntimeAddendum.md Execution Discipline. Human-guide/mandatory before-tool reference; native Git/generated-root constraints bind.

- Roots aren't primary operator manuals; explanation uses [[30_DEVSTACK/surface_system/REF-HUM-SurfaceSystemGuide|Surface System Guide]].

### Codex Only: Execution Discipline

Prefer `~/.codex/skills/`/Taskfile/shell/documented SSOT over vendor runtime lore; deterministic hooks/scripts/templates/repo guards over root prose.

### Fleet Reference: ccc-fusion

Owner `projects/PRJ-AI-InstructionOverlay-ccc-fusion.md`; frozen SHA-256 `0155140087e436d84290c43b82c2d78eab9bd464ff00fbfe1513f08f49eb84f5`. Fleet scope/read rule applies.

- pnpm 10.33 TypeScript monorepo `fusion-workspace`: `@fusion/core`/`@fusion/engine`/`@fusion/dashboard`/`@runfusion/fusion`, desktop/mobile shells, plugin SDK/runtime plugins.
- `pnpm verify:fast`: test-free changed-package artifact bootstrap, scoped typecheck/build, required CLI build/boot smoke; no tests.
- Merge gate: `pnpm lint`/`pnpm typecheck`/`pnpm build`/`pnpm test:gate`. `pnpm test` bounded gate-plus-changed-only. `pnpm test:full`/`pnpm verify:workspace` full sweeps: explicit opt-in, never routine per task.
- Prefer exact-file Vitest: `pnpm --filter @fusion/<package> exec vitest run path/to/test.ts --silent=passed-only --reporter=dot`. `allowFullSuite: true` only if no targetable set; record why.
- Commit prefixes `feat(FN-XXX):`/`fix(FN-XXX):`/`test(FN-XXX):`; task-worktree trailer `Fusion-Task-Id: FN-NNNN`. One coherent commit/step.
- Dashboard: existing tokens/component CSS; no hardcoded pixels/hex/`rgba()`; tokens/`color-mix(...)`; styles beside component, never global.
- Requirements: `FNXC:<Area> YYYY-MM-dd-hh:mm:` comments, concise user requirement/technical decision justifying behavior; update when requirement changes. Prefer JSDoc/focused blocks; no obvious-code narration.

#### Primary references

- `README.md` operator product/development entry.
- `docs/ccc-fusion-product.md` product contract/target architecture/worker compute/operator UX/implementation-truth boundary.
- `docs/architecture.md` lifecycle/persistence/self-healing/process/run-audit architecture.
- `docs/testing.md` authoritative verification/quarantine/surface-enumeration/performance constraints.
- `docs/contributing.md` dependencies/build/contribution.
- `docs/agents.md` Pi extensions/coordination/checkout leases/runtime config.
- `docs/workflow-steps.md` graph-owned workflow/merge-blocking steps.
- `docs/plans/README.md` current-plan authority/history index.
- `docs/secrets.md` secret handling.
- `docs/storage.md` PostgreSQL/task-artifact storage.
- `docs/solutions/` prior bug/architecture fixes; search before known-class repairs.
- `CONCEPTS.md` canonical vocabulary.

### Fleet Reference: hook-tap

Owner `projects/PRJ-AI-InstructionOverlay-hook-tap.md`; frozen SHA-256 `3614f0821506ca064bf0edc09a9fcebf994f1217e993fe85b791ee171078ead8`. Fleet scope/read rule applies.

- Start: repo-local `rg`/file reads, `Taskfile.yml`/`README.md`/`docs/hook-tap-analytics.md`/applicable `docs/plans/` plan.
- Identity: `hook-tap.sh`/`hookstats.py`/`hook_tap_config.py`/`hook-tap-policy.json`/`hooktap_analytics/`/`projector/`/`Taskfile.yml`/`tests/`.
- Checks start `task --list`. Validation floor: `PYTHONDONTWRITEBYTECODE=1 python3 -m pytest tests/analytics -q -p no:cacheprovider`; `PYTHONDONTWRITEBYTECODE=1 /usr/bin/python3 -m pytest -q -p no:cacheprovider`; `ruff check .`; `ruff format --check .`; `git diff --check`.
- Public Python 3.9 support: avoid newer syntax/stdlib behavior unless deliberately changed AND documented.
- Human analytics: `docs/hook-tap-analytics.md`; approved designs/hardening plans: `docs/plans/`.

### Fleet Reference: personal-content-aggregator

Owner `projects/PRJ-AI-InstructionOverlay-personal-content-aggregator.md`; frozen SHA-256 `2f64af75910b2c9ddfee58d60562467f15eebcc83ef87f6eb1ca4aa68833f291`. Fleet scope/read rule applies.

- API/UI `127.0.0.1:8269` default, PCA ports 8260–8279.
- References `PRD-PersonalContentAggregator.md`/`REF-PersonalContentAggregator.md`/`README.md`/`HANDOFF.md`/`docs/CLI_REFERENCE.md`; implemented PRDs `docs/archive/`.
- Python 3.11+, `uv`, Typer/Rich CLI, FastAPI API, SQLite FTS5/JSON1; fastembed/BAAI bge-small default local embeddings, optional openai-compatible backend; Ollama/local LLM defaults, React/Vite/Tailwind web UI, pytest/respx/Playwright tests.
- Discover `make help`/`uv run pca --help`/`docs/CLI_REFERENCE.md`; Makefile `make lint`/`make typecheck`/`make test`/`make golden-check`/`make check`.
- Historical only: `HANDOFF.md` May 2026 resume stabilization, `uv run pytest -q` → `1256 passed, 1 skipped`; ruff/mypy clean; `pca config check`/`pca status`/web tests/build/search smoke passed then. Reverify current state.
