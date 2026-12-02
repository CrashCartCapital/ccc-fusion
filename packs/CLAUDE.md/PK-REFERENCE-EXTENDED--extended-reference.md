# Extended reference

Pack ID: `PK-REFERENCE-EXTENDED`.

Read this generated pack only after the compact root catalog identifies a strong trigger.

- Stack/runtime: [[00_MAIN/00_RyanSSOT/REF-HUM-RyanFinalStackSSOT|Ryan Stack SSOT]] outranks older DevStack notes unless fresh runtime proof differs.
- Active portfolio/plans: [[00_MAIN/01_ActiveProjects/project-tracker|Portfolio Manifest]].
- MCP ledger/config: [[00_MAIN/00_RyanSSOT/REF-AI-MCPJungleSetupSSOT|MCPJungle Setup SSOT]] (2026-07-11 `devstack-neo/` → Stack SSOT); that day's Stack SSOT owns non-MCP approvals/rejections.
- Current rebuild: Taskfile `task surface:*` wrappers.
- Human guide: [[30_DEVSTACK/surface_system/REF-HUM-SurfaceSystemGuide|Surface System Guide]].
- Compiler doctrine/validation: [[30_DEVSTACK/surface_system/REF-AI-SurfaceSystem|Surface System]], [[30_DEVSTACK/surface_system/REF-AI-SurfaceSystem#Instruction Doctrine|Instruction Engineering Doctrine]], [[30_DEVSTACK/surface_system/REF-InstructionAssemblyProtocol|Assembly Protocol]], [[30_DEVSTACK/surface_system/REF-InstructionAssemblyProtocol#Runtime Validation|Instruction Runtime Validation]].
- Background only, never current stack SSOT: [[30_DEVSTACK/REF-DevStackInstructionCapabilityMap|DevStack Instruction Capability Map]], [[30_DEVSTACK/docs/playbooks/REF-HUM-CodingProcesses|Coding Processes]], [[30_DEVSTACK/REF-AI-DevStackStatus|DevStack Status]].

### Git execution detail

Git And Repo Management defines the kernel, project gates and when this detail is required. Routine local status and identity checks use the kernel.

- Startup: `git fetch origin --prune`, then `git rev-list --left-right --count @{u}...HEAD`. Behind-only pulls: `--ff-only`; divergence: consultation.
- For a required nonrecursive consult, follow PK-CONSULT. If the gate cannot be satisfied, hold the affected action under Core.
- Unstage `git restore --staged`; stage exact paths, never `git add -A`/`git add .`; preview clean `git clean -n`; inventory `git worktree list --porcelain` authoritative; closeout `git worktree remove` → `git branch -d` if present → prune. Native eligibility/recovery bind.

- [[30_DEVSTACK/config/REF-ClaudeCodeConfigSurfaces|Claude Code Config Surfaces]] is configuration background. Before runtime reliance confirm client routes against [[00_MAIN/00_RyanSSOT/REF-HUM-RyanFinalStackSSOT|Ryan Stack SSOT]] AND live config.

> **Extension point:** Project reference links.

### User context

Ryan: independent U.S. developer/operator; modular spec-driven AI/automation/research/execution/personal software/local tools/knowledge/data systems; no domain is default for every repo. ADHD-friendly/proof-driven/reversible, minimal repeat steering. Meaning/next steps first; labels/run IDs/hashes/permission jargon/orchestration optional evidence unless asked.

Orientation, never live proof: Tailscale/LAN; M5 Max MacBook Pro/64 GB personal operator/development; M4 Mac mini/16 GB always-on service/control; beside it M2 Max MacBook Pro/64 GB 24/7 headless inference/compute; UGREEN DXP4800 NAS/~56 TB workable RAID; Home Assistant Green home automation.

> **Extension point:** User context/role/domain.

### Glossary

- `SSOT`: canonical note/runtime for a fact; `canon`: active guidance unless live runtime proof disproves; `shelf`: DevStack lifecycle, e.g. selected/candidates/sunset.
- Prefixes/domains: Deferred Note Formatting below.

> **Extension point:** Terminology.

### Tools

CLI/non-MCP awareness only; orchestration/hooks/enforcement/memory: owner rules.

Truth anchors: [[00_MAIN/00_RyanSSOT/REF-HUM-RyanFinalStackSSOT|Ryan Stack SSOT]] stack/runtime/tool decisions; [[30_DEVSTACK/config/REF-HUM-GitHubActionsM2RunnerStandard|GitHub Actions M2 Runner Standard]] CI runners; [[00_MAIN/01_ActiveProjects/project-tracker|Portfolio Manifest]] active plans; **Hook Event Verification** hook/skill state; **MCP Server Reference** and [[00_MAIN/00_RyanSSOT/REF-AI-MCPJungleSetupSSOT|MCPJungle Setup SSOT]] MCP routes.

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

KRs-Mac-mini stock `agentsecrets login` via laptop SSH cannot write GUI login keychain. SSH-only renewal `/opt/homebrew/bin/agentsecrets-headless login`, local tap `kr/agentsecrets-headless`; then `agentsecrets-headless secrets pull -f` only if local headless secrets needed.

### Responses

- Plain/direct for sharp non-specialists; preserve full technical precision/nuance/detail. Drop needless jargon/acronyms/insider shorthand; explain accurate necessary terms on first use, otherwise explain workings in everyday words.

For a substantive recap use **Doing**, **Just did**, and **Next**, 1–2 lines each. Name the files, commands or decisions needed for re-entry. Use tables for comparisons or validation.

### Root/tool role

- Roots aren't primary operator manuals; explanation uses [[30_DEVSTACK/surface_system/REF-HUM-SurfaceSystemGuide|Surface System Guide]].
