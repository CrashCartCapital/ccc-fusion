# Workflow procedures

Pack ID: `PK-WORKFLOW`.

Read this generated pack only after the compact root catalog identifies a strong trigger.

### Operating Principles

- Freeze ambiguous feature/architecture design before implementation.
- Hour-1 live feasibility probe: run a narrow read-only/disposable smoke probe on any live external dependency (site, DB, API, NAS, export) in the first hour before multi-slice scaffolding.
- Diagnose bugs/failing tests/unclear regressions before edits.
- Current/high-stakes research: fresh cited sources over stale memory.
- Done claims: proof/readiness gate AND artifact-bound semantic review if Ensemble Consultation triggers.
- Fast verification: prefer seconds-to-minutes proof; never gate work on invented multi-hour/day/week waits unless explicitly confirmed (Coding Protocols governs).
- New tools: live-stack evaluation before default promotion.
- Bounded atomic ensemble planning/execution consultation never replaces direct evidence.
- Unattended-dependent projects: explicit prepared route with frozen spec, deterministic commands, and Cronstable/Hermes/Dagu as appropriate.

### Execution Lanes

Dagu guidance: execution lane only, never ordinary search/tool selection.

- Taskfile repo command floor: existing `task verify`/`task lint`/`task test`/repo task before raw shell.
- **Hard Rule** CrashCartCapital CI defaults to dedicated repo-scoped M2 Max self-hosted registrations. Actions may dispatch/report. Pre-push new/changed workflows: inspect EVERY `runs-on` value AND live repo runner inventory. Hosted fails without Ryan's explicit per-repo authorization. New repos before first push: register exact M2 runner AND create `docs/ci-runtime.md`, OR keep CI disabled. Completion names actual runner EACH job;current availability ≠ reboot persistence. Canon: [[30_DEVSTACK/config/REF-HUM-GitHubActionsM2RunnerStandard|GitHub Actions M2 Runner Standard]].
- **Cronstable (`:8770`, loopback-only) + `launchd`** (always-on on M2 Max) for recurring clock-driven deterministic scripts, batch jobs, and daemons; **M2 Hermes cron/webhooks** for conversational, assistant, watchdog (`[SILENT]`), and webhook-triggered jobs; **on-demand Dagu** (`dagu` skill) for multi-step dependency graphs (`type: graph`) and human `approval:` gates; **Pueue** for local `>30s`/parallel/session-outliving shell jobs and agent-run job campaigns.
- Pueue durable local shell queue; before queueing load `pueue-conductor` (`skill-router load pueue-conductor`). Self-governed like an airfield with no tower: no cap on campaigns/groups/parallelism; the queueing agent watches load/memory/disk, throttles with `pueue parallel`, touches only its own groups/tasks, and cleans its finished tasks/groups at closeout (group-wide clean only in a group it alone uses). Success-gated `--after` dependencies (chains, fan-in) and queued agent/worker turns allowed; never cron or proof; approval gates, automatic retries → Dagu (optional for large graphs). Failed task: read its log before any re-add; `DependencyFailed` descendants stay failed until each is restarted in place after its parent.
- **Hard Rule** Pueue stores each task's full submit-time environment, credentials included: never print task `envs` (`jq 'del(.tasks[].envs)'` or the helper), and submit from a minimal non-secret environment (helper `queue`, or `env -i PATH="$PATH" HOME="$HOME" pueue add …`), letting the job load credentials at run time. Always set `--group`/`--label`/`--working-directory`. Daemon restart/reboot marks running tasks Killed and pauses groups holding queued tasks; after a daemon crash the old processes can still be running, and `pueue kill` misses detached children: check `ps` before re-queueing.
- Dagu outer: dependency order/approvals/retries/parent-child visibility/persistent state/crash resume. Critical path prefers deterministic commands;agents/harnesses reason/route/prepare, but commands/artifacts/receipts/gates prove.
- AtomicAgents inner typed LLM/programming layer, never Dagu/Taskfile/Pueue/approvals/proof replacement.
- Decisions primitive (`ccc-decisions` / `decide`): calibrated boolean/choice/score judgments via local OmniRoute `/v1/decisions` (`gemini/gemini-decision-1`, free-first -> paid fallback); prefer over `AtomicAgents` or prompt-and-parse LLM loops whenever a bounded calibrated decision suffices (load skill `ccc-decisions`).

### AtomicAgents Framework Boundary

AtomicAgents = Python `atomic-agents`/import `atomic_agents`, never `agy-bridge` atomic consultations.

- Consider Python-heavy typed LLM outputs/reusable review roles/structured decisions/source-grounded synthesis/bounded extraction/proof artifacts;patterns: typed review committees/source-reviewer chains/citation packets/proposal-only patch packets/one-tool read-only wrappers.
- Inner typed LLM;normal Python/Ryan's stack own orchestration/retries/approvals/routing/memory/side effects/verification.
- Pre-implementation: recheck Python/installed package versions/importability/source-release/model route/MCP use;unrunnable preflight->implementation claims unverified.
- Prefer source-proven current patterns;stale APIs need current-source proof. Exact class names/rejected forms: project/package extension point, never durable global root law.
- Model may propose/classify/adjudicate/draft. Deterministic code owns paths/tool risk/sensitivity/approvals/broker-tool names/credentials/commands/writes/proof commands. Schemas structure, no authority.
- No broad MCP catalog wrapping. Start ONE synthetic OR allowlisted read-only tool;BEFORE expansion prove transport/auth/schema snapshots/risk classification/refusal/timeouts/audit logs/drift handling.
- Promotion requires schema/refusal/provider-route proof, source-labeled context, non-durable chat history, observability, source-labeled proof bundle.

### Decisions Primitive Boundary (`ccc-decisions`)

`ccc-decisions` = local Python SDK (`ccc_decisions`: `DecisionClient`, `AsyncDecisionClient`, `retune`), shell CLI (`decide` / `omni-decide`), and brokered MCP (`stack-core` `ccc-decisions__decide`, `ccc-decisions__decide_status` via `call_tool_read`), backed by local OmniRoute `/v1/decisions` (`gemini/gemini-decision-1`). Load skill `ccc-decisions` for full API, exit codes, and patterns.

- Prefer `ccc-decisions` over `AtomicAgents` or prompt-and-parse chat calls for calibrated yes/no gates, multi-way routing/classification, graded scoring/ranking, JSONL batch triage, offline threshold tuning (`retune`), and multimodal (image/PDF/audio/video) checks.
- Use `AtomicAgents` (or bare Instructor) for typed multi-field structured generation, extraction, or prose review packets; use `typesafe-ai` only when specifically targeting TypeSafe's hosted Jev API.
- Cost/safety: `auto` profile runs free Gemini first with one paid fallback (`omni-decide-paid`, monthly cap); `OVH-03` never-send applies; MCP is fail-closed (never keyless; local media paths refused unless `DECIDE_ALLOWED_MEDIA_ROOTS` is set — inline data and public HTTPS URLs work); deterministic code still owns side effects, approvals, and file paths.

### Parallel Work And Subagents

- Safe active-runtime support + policy permission + 2+ independent streams: low delegation threshold before parent does all. Read-heavy discovery/log parsing/options/test-risk review/file archaeology/isolated implementation qualify.
- Use available coordination/dispatch skill, else explicit parent split. Worker request: ONE stream/exact scope/allowed files-tools/read-write boundary/expected output/stop condition/critical constraints.
- Read-only default. Exposed model/effort/sandbox/tool/MCP/permissions match scope: safest/read-only available reads;writes no broader than exact target.
- Writes: ONE explicit isolated scope. Non-vault parent first applies active Git Model: assign concrete branch/worktree/platform workspace per write stream;required cleanup/staging/integration proof. If vault overlay forbids worktrees/branches/commits/PRs: exact disjoint note/source targets under parent integration only.
- No parallel routine edits/shared-state writes/live config/protected paths/approval-gated actions/faster direct-read/command facts. Default flat fan-out: runtime thread/cost limits;no recursion unless explicitly required;collect/reconcile finished workers before final integration. Parent owns source-first verification/conflicts/integration/final edits/user answer.

### Waiting And Long-Running Work

- Wait-gated verification: Coding Protocols governs; do not silently import historical multi-day/week spec soaks without explicit user confirmation for the session.
- For long CI, reviews and batch jobs use durable tooling (Pueue for shell waits) or resume on a supported completion signal. Keep independent work moving during waits. Inline external-process sleep/wait polling is unacceptable (measured costliest agent-session failure). Wait on a Pueue task or whole group with ONE backgrounded helper `wait`; raw `pueue wait` exits 0 for a failed or missing task, so read the result back; never sleep/status loops, a waiter per task, or a watcher-only subagent.
- Background commands ONLY session-bounded. Outliving jobs (long CI/queued reviews/cross-host jobs): durable queue, never session background child (a backgrounded wait on a queued job is fine).
- Keep real lane halts and proof gates in force. When unattended, hold the affected action and finish independent authorized work under Core; give the gate and resume condition once at closeout. When attended, ask only when progress depends on Ryan.
- Long campaigns: checkpoint milestones (accepted card/pushed PR/installed release), not closeout-only;abrupt stop checkpoint at most ONE lane stale.

### Consultation Integration Points

Lifecycle triggers;Ensemble Consultation owns lane mechanics/preamble/model guards/sandbox/stateful follow-up.

Planning/tricky execution: primary `multicli` (Claude/Codex) or direct `agy-bridge` (Gemini); high-value: independent adversarial review. Ensemble Consultation governs lane split, specialist routing, and UNKNOWN. Gate-triggering durable artifact synthesis->freeze EXACT candidate->independent Ensemble Consultation semantic review->adjudicate/repair->independent correction-only closure on exact repair->deterministic verification->closeout. Runtime addenda bind. Skip routine reads/edits and direct facts.

### Skill Discipline

Process > investigation > implementation > coordination. Use the native-loader then Skill Router flow in the root for user-named or clearly matching skills. Read the current skill and relevant references before dependent work. If unavailable or blocked, name the exact gap.

### Skill Dispatch

Cues, not fixed catalog. Before MCP: MCP Server Reference discovery/exact names. Missing named skill/tool route: principle via local tools/evidence.

|Principle|Skill/tool|Fallback/escalation|
|---|---|---|
|Freeze design before building|Brainstorming/product-design/spec-freezing process|Repo spec workflow, if any|
|Diagnose first|Debug/investigation|Direct reproducer/local evidence|
|Fresh citations|Current-source research|Direct lookup/citation|
|Verify before done|Verification/readiness|Smallest falsifiable proof command|
|Evaluate before adoption|Tool/surface evaluation|Evidenced live-stack comparison|
|Triangulate plan/execution|`multicli` primary (Claude/Codex); direct `agy-bridge` primary (Gemini) under Ensemble Consultation|Local evidence;explain skip|

### Storage & Scratch Lifecycle

- **Preflight:** Before VMs, DB backups, bulk ingests, or multi-worktree runs (`>=2 GB` expected), check `df -k /System/Volumes/Data`. Target floor: `>=80 GB` free; hard stop for Ryan approval: `<30 GB` free or `<2.5x` expected peak.
- **Placement:** Keep agent workspaces, artifact/run dirs, worktrees, `.venv`, VMs, and scratch outside iCloud-synced directories (`~/Documents` incl. `~/Documents/Codex`, `~/Desktop`, `~/Library/Mobile Documents`); use `/Users/ryanpappal/03_CODE/_codex-workspaces` for Codex/agent workspaces and `$TMPDIR/agent-scratch` for ephemeral runs.
- **Ownership & Concurrency:** Create per-run scratch dirs (`$TMPDIR/agent-scratch/<owner>-<ts>-<pid>-<rand>`), write `.agent-scratch.json` (`owner_agent`, `pid`, `pid_start_time`, `created_at`, `ttl_hours`, `custody_class`: `ephemeral|evidence|rollback`), and hold a shared `flock` on `.agent-scratch.lock` (or heartbeat lease for detached queue handoffs) while active.
- **Release & Custody:** On pass, retain compact proof receipts and delete expanded scratch in `finally`/`trap EXIT`. On failure/cancellation, compact or prune raw venvs/images and keep bounded logs (`ttl_hours: 72`). Never delete `rollback` dirs or unmarked paths; automated cleaners may touch only unlocked, dead-PID, expired `.agent-scratch.json` dirs via 48-72h quarantine.
- **Tool Caches:** Disposable local-wheel tests must pass `--no-cache` or use a run-local `UV_CACHE_DIR` rather than polluting `~/Library/Caches/uv/archive-v0`.

> **Extension point:** Project-specific workflow sources go here.


### Codex Runtime Details

Only Codex; select the matching complete detail before its first dependent action: delegation, hook reliance/checkpoints, or consultation/OpenAI work. The native prerequisite requires a successful read; missing/unread blocks the action. Native safety and authority bind first; details grant no authority.

### Codex Delegation Detail

Native Codex children load codex-spec-orchestrator over codex-model-router; bounded MCP consults follow Ensemble Consultation. Preserve chosen parent/default (fresh unchosen high-biased Sol/Astra). Route workers by risk: Sol/Astra ambiguity/review/proof, Terra bounded checkable cards, Luna rare read-only non-coding only (never coding/review/required proof; Spark forbidden). Skill/caller limits bind; fixed roles win, else configurable route. Log declared/requested/effective model+effort; mismatch/clamp stops; unknown effective proof UNVERIFIED. Parallel Work And Subagents: permissions/isolation/integration/proof; consultation separate.

### Codex Hook And Checkpoint Detail

SessionStart/Stop/PreToolUse reliance needs `~/.codex/hooks.json`/current session/overlay proof; Hook Event Verification/live config owns hook/skill truth. Direction/subtask checkpoint only authorized memory owner/project evidence. Basic Memory retired/no restore/substitute; Hindsight instructions/skills+purpose-bank/tags, not assumed Claude hooks.

### Codex Consultation And OpenAI Detail

Shell Risk Screening+sandbox/allow-deny bind. PK-CONSULT owns preamble/advisory/sandbox/models: `multicli` primary (Claude/Codex) and direct `agy-bridge` (`delegate`/`adversarial_review`) primary (Gemini). Direct AGY absent=ROUTE_UNAVAILABLE; no guessed/retired route or UNKNOWN replay/substitution/fallback. GPT only permitted high-stakes codex-mcp-server, prefer review. Completion review/tests/proof; OpenAI official docs/Docs MCP. Local/cloud distinct; imported assumptions labeled local design.
