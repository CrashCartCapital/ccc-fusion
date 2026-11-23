# Memory surfaces

Pack ID: `PK-MEMORY`.

Read this generated pack only after the compact root catalog identifies a strong trigger.

- Keep root instruction files coherent and intentional. Add rules only when they materially improve recurring behavior.
- Reference files and notes instead of pasting large bodies into chat.
- Checkpoint durable lessons to the owning memory surface (see Memory Surface Reference) at natural phase breaks and before major direction changes.
- Compact after finishing a logical phase or when the session starts to carry stale branches.
- Reset the approach after two failed correction cycles with no real delta.

> **Extension point:** Project-specific checkpoint targets and compaction triggers go here.

Legacy runtime SSOTs (verify live before relying):

- Use [[00_MAIN/00_RyanSSOT/REF-HUM-RyanFinalStackSSOT|Ryan Stack SSOT]] for current memory/knowledge-surface health, rejected/retired status, and live-empty/stale distinctions.
- Hindsight banks, models, tags, hooks, and operating rules are governed by [[30_DEVSTACK/config/REF-AI-HindsightRuntimeSSOT-2026-07-15|Hindsight Runtime SSOT]].
- qmd, mdidx, llmwiki, and llm-wiki-compiler were rejected and deregistered on October 3, 2026. Basic Memory was retired on September 18; Kwipu was removed on August 24. These are tombstones, not live-empty recommendations. No replacement is chosen by this guidance.

### Surface Map

| Surface | Scope | Best For | Write Cost |
|---|---|---|---|
| `AI-Workspace` (`~/AI-Workspace`) | M5↔M2 Git + KiwiFS (`:3333` UI / `:3334` M2 daemon) | AI-centric Markdown: domain ground-truth ledgers, cross-repo specs/briefs/plans, research syntheses, ADRs, bug/error/fix registries | Low; commit exact paths + `ai-workspace-sync` |
| Hindsight (`:8888` on M2, when configured) | Per-bank Postgres | Distilled source-linked experiential lessons, operator preferences, and cross-session pointers; explicit bank required | Medium; bank choice and provenance matter |
| `Ryan-Vault` (`~/01_VAULT/Ryan-Vault`) | M5 Obsidian + 30m M2 read copy | Human-first `Projects/`, `References/`, `Personal/` notes; active-owner read + instruction/plan-governed control (preserving delete/move/rename, Obsidian-config, `OVH-03`, and keeping any still-present `Private/` off-limits) | M5 edits only; never dump AI scratch |
| `KnR-Vault` (`~/01_VAULT/KnR-Vault`, archived on M2) | Legacy Obsidian vault | Read-only fallback for unmigrated historical context not yet exported elsewhere | Read-only fallback (no new routine notes outside `30_DEVSTACK/surface_system/`) |
| `03_CODE/<repo>/docs/` | Per-repo Git | Version-coupled code specs, PRDs, architecture, tests | Repo branch/PR workflow |
| `PrimeTask` | M2 scoped adapter / UI | Sole owner of tasks, milestones, due dates, dependencies, and completion status | Live Space write |
| Session/runtime context store (when configured) | Ephemeral session state | Within-session context routing, hook gating, transient state | Cheap; resets per session |
| GitNexus or equivalent code graph | Code graph | Cross-repo symbol search, code archaeology, structural facts | Read-only from the agent's view |

### Retrieval Order

1. **Route directly to active owners first:** **PrimeTask** for live tasks, milestones, dates, and status; **`03_CODE/<repo>/docs/`** for code-coupled specs/tests; **`AI-Workspace`** (`INDEX.md`, `rg`, or KiwiFS `/api/kiwi/search`) for cross-repo specs/briefs, domain ground-truth ledgers, research, ADRs, and bug/fix logs; **`Hindsight`** (explicit bank) for distilled lessons/preferences; and **`Ryan-Vault`** as an active owner for human-first notes/overviews (reads follow task relevance; edits/control follow Ryan's instruction, rules, and plans).
2. **Legacy fallback second:** Search `KnR-Vault` only when active surfaces lack unmigrated historical context. Verify dates and live state/code before relying on legacy notes. Active Surface edits under `30_DEVSTACK/surface_system/` and `surface-roots` remain KnR's authorized build/install lane.

### AI-Workspace Discipline

- Follow `~/AI-Workspace/RULES.md` (format §3, ledger standards, binary hygiene §4, sync §5): target `<=350` lines (soft cap ~500 lines / 20 KB) with `TL;DR:`, compact tables, explicit IDs, `verified` dates, and `Open Unknowns`, using 5-field `AIW frontmatter` (`title`, `type`, `status`, `updated`, `tags` + optional `project_code`/`task_code` on briefs). Keep vendor bundles, `node_modules/`, and generated renders ignored in `.gitignore`.
- **M5 ↔ M2 sync:** On M5 CLI, run `ai-workspace-sync --status`, stage exact paths on the active sync branch (`RULES.md` §5), commit, and run `ai-workspace-sync` (never raw `git push` alone; stop and coordinate if another session holds tracked edits). Browser edits via KiwiFS `:3333` commit directly on M2 (`RULES.md` §5; never run raw `git pull` on M2 while KiwiFS runs).
- **Promotion (`AI-Workspace` → `Hindsight`):** Keep full ledgers, specs, decisions, and fix logs in `AI-Workspace`; promote only 1–3 sentence source-linked takeaways when authorized via `memory-surface-router` (candidate contract + purpose-matched bank).

### Ryan-Vault & KnR-Vault Boundaries

- **`Ryan-Vault` (`Projects/`, `References/`, `Personal/`):** No private human notes or per-note AI read blocks live inside `Ryan-Vault` (any truly private notes stay outside the vault; treat any still-present `Ryan-Vault/Private/` folder as off-limits until Ryan removes or archives it). Agents may read `Ryan-Vault` as an active owner when relevant and control/edit all aspects **exclusively on Ryan's instruction and/or in accordance with his rules and plans** — preserving delete/move/rename, Obsidian-config, and `OVH-03` never-send gates (writes on M5 only; M2's 30-min mirror is read-only). Never store full financial account, routing, or payment card numbers, `_secrets`/`.secrets` contents, or credential values (account logins, passwords, PINs, card security codes, API keys, tokens) (`OVH-03`) in `Ryan-Vault`, keep them outside models and indexes, never dump AI scratch or raw specs here, preserve Ryan's own writing in `Personal/`, and follow `261115-Vault rules for agents.md`.
- **`KnR-Vault`:** Read-only legacy fallback outside authorized `30_DEVSTACK/surface_system/` and `surface-roots` work. Respect `KnR-Vault`'s root protected-path exclusions per `KnR-Vault`'s own `CLAUDE.md`/`AGENTS.md` (vault overlay) and full case-insensitive archive exclusions (`_archive`/`_ARCHIVE`/`_sunset`/`_sources`/`_lame`/`99_ARCHIVE`, lifting only when task-necessary). Preserve vault Git rules (no branches, worktrees, unrequested commits, or pushes).

### Read And Trust State

- Query Hindsight only after current route proof. Treat its reads and writes as bank-scoped private context; verify the active bank and purpose before relying on them. Do not route new operations to retired Basic Memory.
- `agent-session-search` is read-only transcript archaeology. Use exact literal queries and treat snippets as private, stale-prone leads until checked against transcript, live files, git, or runtime state.
- Use scoped direct `rg` or reads for the local corpus, with protected/archive exclusions. Do not query, reinstall, or substitute retired qmd, mdidx, or llm-wiki tools without a new owner decision.
- Hindsight vector provenance may be unknown even when dimensions match. Separately, the CCC vault corpus is BGE-M3 1024d; any embedding-model change requires full wipe and rebuild, never partial rebuild.

### Routing Rules

- **Default** — choose one owning surface for each durable fact; duplicate writes only when one surface is explicitly a pointer or summary of the other.
- **Default** — cross-repo working specs, briefs, ground-truth ledgers, research, ADRs, and bug/fix logs → `AI-Workspace`; code-coupled PRDs/specs/tests → `03_CODE/<repo>/docs/`; human-first guides and overviews → `Ryan-Vault` (reads when relevant; edits/control exclusively on Ryan's instruction, rules, and plans).
- **Default** — operator-wide durable lessons and preferences → the purpose-matched Hindsight bank when Hindsight is active and authorized (`memory-surface-router`); verify the bank before write.
- **Default** — within-session ephemeral state → the runtime/session context store when available. A governed checkpoint hook may retain only evidence-linked, redacted durable lessons through the candidate policy in the runtime SSOT.

### Hindsight Bank Discipline

- **Hard Rule** — pass an explicit purpose-matched bank on every Hindsight call. Current routing is instruction-governed; the service-specific coarse admission guard rejects missing or non-admitted banks but does not prove that an admitted chosen bank is semantically correct.
- **Default** — route operational tool/runtime lessons to `agent_ops`; whole-life preferences and durable personal context to `life`; cross-project lessons and re-entry context to `projects`; trading research process and methodology to `trading_research`; synthetic probes only to `canary`. Keep `professional_admin` reserved and `default` unused.
- **Default** — use tags such as `project:<slug>` and `cwd_hash:<hash>` inside shared banks; do not create a bank per project.
- **Hard Rule** — Hindsight is not the owner of current facts, full transcripts, active task state, prices, positions, balances, credentials, or protected health information. Store source-linked lessons and preferences, and verify recalled claims against their canonical owner before action.

### Write-Before-Recall

- Before a checkpoint, name what should be remembered and to which surface; do not let it default.
- If a checkpoint-critical memory write fails, surface the error, mark the memory as unwritten, and use an approved fallback only if the routing rule permits it.

> **Extension point:** Project-specific memory routing and Hindsight bank assignments go here.
