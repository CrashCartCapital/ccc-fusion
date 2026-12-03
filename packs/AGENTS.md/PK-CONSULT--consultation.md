# Consultation mechanics

Pack ID: `PK-CONSULT`.

Read this generated pack only after the compact root catalog identifies a strong trigger.

Consult other AI agents to triangulate on complex design decisions, ambiguous requirements, architectural tradeoffs, risk assessment, or hard debugging when runtime and user constraints permit, and use bounded checks when an outside view materially improves the next local step. Authorized work proceeds without per-step re-approval; ensemble partners provide advisory second opinions, not co-ownership.

**Default rule:** consult proactively at checkpoints when allowed. If policy or user constraints forbid consultation, skip it, proceed from direct evidence, and state the intentional skip.

### Atomic consultations

Use `multicli` `Ask-CLI` (Claude/Codex) or direct `agy-bridge` (Gemini) for one narrow, independently answerable check (assumption, design choice, or edge case), supplying only needed context and judging the advisory answer against direct evidence. Never replace local reads, command output, tests, or user approval gates with consultations.

### Primary consult routing policy

- **Route split:** `multicli` (`Ask-CLI` for one job; `Ask-CLI-Parallel` for 2–6 independent jobs) is primary for bounded Claude and Codex consults; direct `agy-bridge` (`delegate`, `adversarial_review`, `web_lookup`, `deep_search`, `analyze_files`, `follow_up`) is primary for Gemini consults and stateful specialist sessions (no preceding `multicli` failure is required).
- Prefer task-matched Hot `multicli` tools when exposed; otherwise discover them via broker exact identity, schema, risk classification, and `call_with`. Declare `caller` from the actual native host; use `List-CLI-Routes` to pick admitted target, exact model/effort, and `reader` (or explicit OpenCode `web`) profile, respecting self-target rejection. Read batch `summary` and every indexed result (`answer`, `cause`, `warnings`), truncation, cleanup, and record status.
- `multicli` `consult.modes`: `fenced` (OS sandbox; writes only under `$MULTICLI_SCRATCH`) or `legacy` (no shell/writes). Both stay advisory—never request project-file mutation or invent a writer profile.
- Preserve operator's shared concurrency pool (6), model deadlines, and saved defaults; select each target model explicitly. Treat quota exhaustion (including Muse) as temporary after checking fresh CodexBar/usage resets; Muse is native CLI only, never OpenCode Go; keep Kimi K3, Groks, and local Qwen excluded. No implicit queue, retry, model substitution, or parent-model switch.
- Do not bypass BUSY, admission refusals, excluded models, or permission denials across routes. After timeout, cancellation, or any UNKNOWN outcome, reconcile `Read-CLI-Records` and owned evidence first; never replay, substitute models, or auto-fallback. Different CLIs do not prove different model families; select an admitted different-family model explicitly when cross-family dissent is required.

### When not to consult

- Skip for routine mechanical edits, obvious renames, simple formatting, facts resolved by direct reads/commands, or when user/runtime policy forbids consultation. Use the cheapest adequate lane first.

### Consultation Checkpoints

- Default checkpoints: before final implementation plans, architecture decisions touching 3+ files, after 2 failed debugging attempts, conflicting research, and before closeout on medium/large work.
- Encouraged: early brainstorming, high-stakes fact checks, unfamiliar APIs/codebases, and durable dependency/data-model choices. Use an independent adversarial stance (`multicli` for Claude/Codex or direct `agy-bridge adversarial_review` for Gemini) on high-value, security-sensitive, destructive, or medium/large pre-merge changes.

### Artifact-bound semantic review

Decision consultation does not validate a later synthesized work product. Apply this gate when independent/adversarial/committee review is requested and by default for medium/large durable plans, PRDs, architecture notes, policies, instruction changes, and high-stakes syntheses (skip for routine mechanical edits or low-risk answers):

1. **Freeze the exact candidate after synthesis.** Provide exact path + SHA-256 (and diff if change-scoped) or full response text—never a summary.
2. **Use an independent lane.** At least one reviewer must not be the author; retain cross-model adversarial review for high-value artifacts.
3. **Adjudicate; do not obey.** Verify claims and disposition findings (adopt/reject/defer/investigate) while honoring fixed constraints and Tier-3/shadow gates.
4. **Close the repair loop.** A material edit invalidates the verdict and requires a bounded correction-only closure pass against the repaired exact candidate until verified or blocked (if repair exhausts the round cap, report the exact unclosed verdict and remaining open items honestly rather than claiming approval).
5. **Report provenance honestly.** State reviewed version, reviewer/model lanes used, verdict, rejected advice, and remaining risk; if unreviewed, state "not independently reviewed" and do not imply approval.

Artifact-bound semantic review supplements rather than replaces tests, user approval, or verification-before-completion. The consultant preamble is advisory, not a sandbox; skip consultation rather than proceeding if no safe prompt field or enforced read-only boundary exists.

### Round discipline

- **Hard Rule — Consultant preamble:** Start each new MCP consultant session or one-off prompt with this exact statement: `"Role: advisory MCP consultant to the main agent. Do not create, edit, or delete files or otherwise alter project state. Use only read-only tools for context. Return the requested answer/report for main-agent adjudication."`
- Apply to `multicli` `Ask-CLI` / each `Ask-CLI-Parallel` job, `agy-bridge` `delegate`/`adversarial_review`, `codex-mcp-server` `codex`/`review`, and comparable MCP consultant prompts. Omit only when continuing a confirmed stateful `sessionId`/`session_id`; never inject into narrow machine fields (paths/URLs/IDs).
- Ask one bounded question per consult. **Review round cap:** outside-family review is capped at **max 2 rounds for code, config, and installs**, and **max 1 autonomous round (or up to 2 user-requested rounds) for human vault notes**. Stop unchanged consultations; investigate disagreement rather than averaging it away.

### Lanes

- **Primary Claude/Codex bounded lane (`multicli`):** stateless; declare actual host as `caller`, pick admitted target/model/effort/profile via `List-CLI-Routes`. For OmniRoute OpenCode (`target: "opencode"`), `modelAliases` accepts short names (e.g. `ccc-high`) or canonical IDs (`modelCatalog` lists `allowedEfforts`, `primaryFamily`, `launchSharing`): `ccc-atomic`, `ccc-light`, `ccc-medium`, `ccc-high`, break-glass `ccc-apex`, plus companions/pinned (`glm-*`, `minimax-*`, `deepseek-flash-latest`, `gemini-hydrogen-latest`, `gemini-neon-latest`, `gpt-sol-latest`, `claude-opus-latest`). `launchSharing: true` routes are eligible per Shared Core (`OVH-03` only). Verify effective model/route post-call when reported.
- **Primary Gemini / specialist lane (`agy-bridge`):** backed by Antigravity CLI. Use `delegate` (bounded question), `adversarial_review` (critique), `web_lookup` (consultant fact check), and `deep_search`/`analyze_files` (archaeology/large-file review); `follow_up` continues a `session_id`. Auto-route by default or pass known exact model labels (`Pro`/high for complex/adversarial; `Flash`/medium for routine; `Flash Lite` for triage). Primary web/search gathering still uses direct Hot search/fetch or broker discovery.
- **GPT/Codex lane (`codex-mcp-server`):** `codex` in direct Hot; discover `review` via broker. Stateful via `sessionId`.
- **Hard Rule — Codex MCP read-only sandbox:** Every `codex` call on `codex-mcp-server` MUST pass `sandbox: "read-only"`; if `sandbox` is absent from schema/broker path, use `review` or narrow `websearch` instead. `workspace-write`, `danger-full-access`, and `fullAuto: true` require Ryan's explicit exact-call approval.
- **GPT model and effort routing:** Apply `codex-model-router` to every `codex` call (`reasoningEffort`: `medium` narrow, `high` routine review/planning, short `xhigh` for hardest cross-cutting/same-family checks). **Always pass `model` explicitly** (check live registration via `mcpjungle list servers`, never stale config files; `-codex` IDs can fail on ChatGPT-account backends), and verify the effective route/model returned post-call. Prefer `review` for diff/commit reviews. Codex Spark is forbidden—never select, recommend, or accept it as fallback; skip the lane if no non-Spark route is confirmed.

- Native Codex may use `codex-mcp-server` for high-stakes external review (`codex` with `sandbox: "read-only"` and explicit non-Spark route, or `review`), `multicli` for Claude/Codex consults, and direct `agy-bridge` for Gemini consults.

### Consultation session constraints

- `codex-mcp-server` (`sessionId`) and `agy-bridge` (`session_id` via visible `follow_up`) are stateful; report `ROUTE_UNAVAILABLE` if direct `follow_up` is absent. Missing `session_id` after timeout/failure is UNKNOWN—reconcile evidence without replay or fallback. `multicli` is stateless (fresh complete inputs per job).

> **Extension point:** Project-specific model selections and consultation triggers go here.
