# Memory surfaces

Pack ID: `PK-MEMORY`.

Read this generated pack only after the compact root catalog identifies a strong trigger.

- Keep root instruction files coherent and intentional. Add rules only when they materially improve recurring behavior.
- Reference files and notes instead of pasting large bodies into chat.
- Checkpoint durable lessons to the owning memory surface (see Memory Surface Reference) at natural phase breaks and before major direction changes.
- Compact after finishing a logical phase or when the session starts to carry stale branches.
- Reset the approach after two failed correction cycles with no real delta.

> **Extension point:** Project-specific checkpoint targets and compaction triggers go here.

Current truth anchors:

- Use [[00_MAIN/00_RyanSSOT/REF-HUM-RyanFinalStackSSOT|Ryan Stack SSOT]] for current memory/knowledge-surface health, rejected/retired status, and live-empty/stale distinctions.
- Hindsight banks, models, tags, hooks, and operating rules are governed by [[30_DEVSTACK/config/REF-AI-HindsightRuntimeSSOT-2026-07-15|Hindsight Runtime SSOT]].
- qmd, mdidx, llmwiki, and llm-wiki-compiler were rejected and deregistered on October 3, 2026. Basic Memory was retired on September 18; Kwipu was removed on August 24. These are tombstones, not live-empty recommendations. No replacement is chosen by this guidance.

### Surface Map

| Surface | Scope | Best For | Write Cost |
|---|---|---|---|
| `AI-Workspace` (`/Users/ryanpappal/AI-Workspace`) | M5↔M2 Git + KiwiFS `:3333` | AI-centric Markdown: domain ground-truth ledgers, cross-repo specs/briefs/plans, research syntheses, ADRs, bug/error/fix registries | Low; commit exact paths + `ai-workspace-sync` |
| Hindsight (`:8888` on M2, when configured) | Per-bank Postgres | Distilled source-linked experiential lessons, operator preferences, and cross-session pointers; explicit bank required | Medium; bank choice and provenance matter |
| `Ryan-Vault` (`/Users/ryanpappal/01_VAULT/Ryan-Vault`) | M5 Obsidian + 30m M2 read copy (excl. `Private/`) | Human-first 1-page `Projects/` overviews, `References/` guides, personal notes; governed by 6-field header | High; check `ai_read`/`ai_edit`, never dump AI scratch |
| `KnR-Vault` (`~/01_VAULT/KnR-Vault`, archived on M2) | Legacy Obsidian vault | Read-only fallback for unmigrated historical context not yet exported elsewhere | Read-only fallback (no new routine notes outside `30_DEVSTACK/surface_system/`) |
| `03_CODE/<repo>/docs/` | Per-repo Git | Version-coupled code specs, PRDs, architecture, tests | Repo branch/PR workflow |
| `PrimeTask` | M2 scoped adapter / UI | Sole owner of tasks, milestones, due dates, dependencies, and completion status | Live Space write |
| Basic Memory (retired) | Historical per-project notes | Existing residue only; no current service route | No new writes |
| Session/runtime context store (when configured) | Ephemeral session state | Within-session context routing, hook gating, transient state | Cheap; resets per session |
| GitNexus or equivalent code graph | Code graph | Cross-repo symbol search, code archaeology, structural facts | Read-only from the agent's view |
| Compiled-wiki query surface (none installed) | LLM-wiki query | Reads compiled wiki content; not a source of truth or memory writer | Read-only |
| `llm-wiki-compiler` (retired) | Historical wiki write surface | No selected replacement | No new writes |

### Retrieval Order

1. **Route directly to active owners first:** **PrimeTask** for live tasks, milestones, dates, and status; **`03_CODE/<repo>/docs/`** for code-coupled specs/tests; **`AI-Workspace`** (`INDEX.md`, `rg`, or KiwiFS `/api/kiwi/search`) for cross-repo specs/briefs, domain ground-truth ledgers, research, ADRs, and bug/fix logs; **`Hindsight`** (explicit bank) for distilled lessons/preferences; and **`Ryan-Vault`** for permitted human notes/overviews (only after excluding `Private/` and checking the 6-field header).
2. **Legacy fallback second:** Search `KnR-Vault` only when active surfaces lack unmigrated historical context. Verify dates and live state/code before relying on legacy notes. Active Surface edits under `30_DEVSTACK/surface_system/` and `surface-roots` remain KnR's authorized build/install lane.

### AI-Workspace Discipline

- Optimize files for AI retrieval and token efficiency per `/Users/ryanpappal/AI-Workspace/RULES.md` and `SCHEMA.md` (100–350 lines target, ~500-line / 20 KB soft cap; `TL;DR:`, compact tables, explicit IDs, verbatim errors, `verified` dates, `Open Unknowns`), not human narrative polish.
- Authoring requires all 6 fields (`title`, `type`, `status`, `owner`, `updated`, `tags`) on new/updated pages (legacy `agent-brief` headers remain readable); `SCHEMA.md` enforces `title` at the `kiwifs lint` gate.
- Folders: `ground-truth/`, `projects/`, `briefs/`, `research/`, `decisions/`, `fixes/`, `_templates/`, `_archive/` (never `rm`). Keep existing inbound-linked paths intact and keep vendor packages / multi-MB renders ignored in `.gitignore`.
- **M5 ↔ M2 sync:** On M5 CLI, run `ai-workspace-sync --status`, stage exact paths on `agent/kiwifs-20261116`, commit, and run `ai-workspace-sync` (never raw `git push` alone; stop and coordinate if another session holds tracked edits). Browser edits via KiwiFS `:3333` commit directly on M2 (`RULES.md` §5; never run raw `git pull` on M2 while KiwiFS runs).
- **Promotion (`AI-Workspace` → `Hindsight`):** Keep full ledgers, specs, decisions, and fix logs in `AI-Workspace`; under Hindsight's durable-lesson/long-horizon routing rules, promote only 1–3 sentence source-linked takeaways to the matching bank.

### Ryan-Vault & KnR-Vault Boundaries

- **`Ryan-Vault` (`Projects/`, `References/`, `Private/`):** Exclude `Private/` before discovery. Inspect **only** the 6-field frontmatter (`type`, `created`, `modified`, `ai_read`, `ai_edit`, `tags`) before passing any note body to a reader, search snippet, or indexer: `ai_read: open` permits automatic reads; `ai_edit: open` plus task authority permits edits on **M5 only** (M2's 30-min mirror is read-only); `ask` requires Ryan's explicit approval for that specific action; `closed`, missing, or malformed fields stop automatic access. Never write AI scratch, raw specs, or process logs here. Vault prose-style rules remain under the `#8C` hold (not yet rolled out via Surface; do not treat workshop drafts as settled Surface prose rules until Ryan says `"style rules ready"`).
- **`KnR-Vault`:** Read-only legacy fallback outside authorized `30_DEVSTACK/surface_system/` and `surface-roots` work. Protected exclusions are separate and strict per `VaultOverlay`: `_secrets` is opaque to reads, scans, and writes; `_KELSEY` requires an explicit request and closed-loop confirmation; `.obsidian` requires an explicit proposal and affirmative informed confirmation. Only archive exclusions (`_archive`/`99_ARCHIVE`) lift when task-necessary. Preserve vault Git rules (no branches/worktrees/general commits/pushes).

### Read And Trust State

- Query Hindsight only after current route proof. Treat its reads and writes as bank-scoped private context; verify the active bank and purpose before relying on them. Do not route new operations to retired Basic Memory.
- `agent-session-search` is read-only transcript archaeology. Use exact literal queries and treat snippets as private, stale-prone leads until checked against transcript, live files, git, or runtime state.
- Compiled-wiki answers are corpus-bound and source-dated; do not use them for current stack, MCP, or runtime truth without matching freshness proof.
- Use scoped direct `rg` or reads for the local corpus, with protected/archive exclusions. Do not query, reinstall, or substitute retired qmd, mdidx, or llm-wiki tools without a new owner decision.
- No wiki promotion service is selected. Preserve existing source-grounded project evidence; adopting a replacement or writing to another memory service requires its own authority.
- Hindsight vector provenance may be unknown even when dimensions match. Separately, the CCC vault corpus is BGE-M3 1024d; any embedding-model change requires full wipe and rebuild, never partial rebuild.

### Routing Rules

- **Default** — choose one owning memory surface for each durable fact; duplicate writes only when one surface is explicitly a pointer or summary of the other.
- **Default** — operator-wide durable lessons → the purpose-matched Hindsight bank when Hindsight is active; verify the bank before write.
- **Default** — repo-specific lessons that should travel with the project remain in its existing authorized evidence/handoff surface. Basic Memory is retired; do not invent a replacement or duplicate memory writes.
- **Default** — long-horizon observation streams → the purpose-matched Hindsight bank when Hindsight is active; verify the bank before write.
- **Default** — within-session ephemeral state → the runtime/session context store when available. A governed checkpoint hook may retain only evidence-linked, redacted durable lessons through the candidate policy in the runtime SSOT.
- **Conditional** — a future wiki write surface needs Ryan's selection and an explicit scoped task before use; durability or useful structure alone does not authorize adoption.

### Hindsight Bank Discipline

- **Hard Rule** — pass an explicit purpose-matched bank on every Hindsight call. Current routing is instruction-governed; the service-specific coarse admission guard rejects missing or non-admitted banks but does not prove that an admitted chosen bank is semantically correct.
- **Default** — route operational tool/runtime lessons to `agent_ops`; whole-life preferences and durable personal context to `life`; cross-project lessons and re-entry context to `projects`; trading research process and methodology to `trading_research`; synthetic probes only to `canary`. Keep `professional_admin` reserved and `default` unused.
- **Default** — use tags such as `project:<slug>` and `cwd_hash:<hash>` inside shared banks; do not create a bank per project.
- **Hard Rule** — Hindsight is not the owner of current facts, full transcripts, active task state, prices, positions, balances, credentials, or protected health information. Store source-linked lessons and preferences, and verify recalled claims against their canonical owner before action.

### Write-Before-Recall

- Before a checkpoint, name what should be remembered and to which surface; do not let it default.
- If a checkpoint-critical memory write fails, surface the error, mark the memory as unwritten, and use an approved fallback only if the routing rule permits it.

> **Extension point:** Project-specific memory routing, bank assignments, or per-project wiki paths go here.
