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

### Git execution detail

Git/gh/PR/worktrees under Git And Repo Management: after first repo-root-only check, read this before EVERY governed action; missing/unread blocks; native gates bind.

- Startup: `git fetch origin --prune`, then `git rev-list --left-right --count @{u}...HEAD`. Behind-only pulls: `--ff-only`; divergence: consultation.
- Non-recursive AI consult e.g. `agy-bridge adversarial_review`; unavailable/unapproved: stop/checkpoint.
- Unstage `git restore --staged`; stage exact paths, never `git add -A`/`git add .`; preview clean `git clean -n`; inventory `git worktree list --porcelain` authoritative; closeout `git worktree remove` → `git branch -d` if present → prune. Native eligibility/recovery bind.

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
- Pueue `pueue`: durable local shell queue for long/parallel jobs and campaigns (skill `pueue-conductor`); never cron/proof; never print task `envs`.
- Worktrunk `wt`: worktree/change helper where permitted.
- Decisions CLI `decide` / `omni-decide`: calibrated boolean/choice/score gates, batch triage, and offline `retune` via local OmniRoute `/v1/decisions` (skill `ccc-decisions`).

#### Active Stack Surfaces

- oMLX/OmniRoute/Ollama-oMLX shim inference/routing (plus OmniRoute `/v1/decisions` via `ccc-decisions`): MCP/OmniRoute rules + live health/models first.
- Dagu/Ralph Orchestrator prepared unattended execution only if named by project/overlay; Workflow Recipes selects lane.
- GitHub Actions/repo-scoped M2 Max PR/branch runners: read `docs/ci-runtime.md`, verify live runner/executor; global rules in M2 standard.
- Runtime hooks/shell-risk/market-data/checkpoint/broker-drift guards: Hook Event Verification + live config before diagnosis.
- Scoped rg/reads/selected code-intel retrieval; qmd/mdidx/llmwiki/llm-wiki-compiler retired, no wiki replacement selected.

> **Extension point:** Tools/overrides.

### Deferred Note Formatting

For human notes in `~/01_VAULT/Ryan-Vault/`, read `~/01_VAULT/Ryan-Vault/261115-Vault rules for agents.md` and the matching `Templates/` file before authoring. Apply those rules from any working directory. Run `~/.local/bin/vault-check` on each touched note and inspect the rendered result.

The following conventions apply to KnR-Vault notes and Surface instruction sources.

- Prefixes `PRJ-`/`FLX-`/`REF-`/`THESIS-`/`TPL-`/`KB-`; new-note domains `ccc`/`dev`/`sanctuary`/`clinical`/`meta`.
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
