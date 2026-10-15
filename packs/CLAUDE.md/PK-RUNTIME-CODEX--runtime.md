# Codex runtime

Pack ID: `PK-RUNTIME-CODEX`.

Read this generated pack only after the compact root catalog identifies a strong trigger.

### Active Client And Runtime Scope

Identify the active client from trusted native host/session context: Codex, OpenCode, AGY CLI, or Muse. A model name, provider, MCP server, or the filename `AGENTS.md` does not identify the host. Shared and project rules apply to all four; apply only the matching client section below. If host identity is unknown, retain shared safety rules and resolve identity before client-specific actions. `PK-RUNTIME-CODEX` is this shared AGENTS runtime pack's compatibility ID, not an instruction to act as Codex. Local Codex support does not prove instruction delivery to a separate ChatGPT cloud chat.

The following Codex Only sections apply exclusively when the active host is Codex.

### Codex Only: Execution Discipline

- Follow the target repo's project-local git model for branches, worktrees, commits, and generated roots. For non-vault code repos, the shared **Git And Repo Management** component is the default model; for `KnR-Vault`, the vault overlay stays stricter and excludes that component.
- Prefer `~/.codex/skills/`, Taskfile, shell, and documented SSOT notes over vendor-specific runtime lore.
- Prefer deterministic guardrails in hooks, scripts, templates, and repo tooling over prose expansion in the root file.

### Codex Only: Codex Worker Model Tiering

- Before Codex delegation, load `codex-spec-orchestrator` and follow its current worker eligibility, model and effort policy. For this workflow, it takes precedence over conflicting legacy guidance in `codex-model-router`, including that router's Luna coding fast path.
- Current policy uses `gpt-6-astra` leadership at a supported task-matched effort, or `gpt-6.1-sol` leadership at `max`, with `gpt-6.1-sol` workers at task-matched effort. Luna is reserved for the skill's narrowly permitted read-only, non-coding work; never use it for coding, code review or required acceptance/proof. Follow the skill's exact effort limits and verify caller support. Do not change the current parent model automatically.
- Record declared, requested and effective child model/effort separately. A requested model does not override a named role's fixed configuration. Use a supported configurable worker route when necessary. A known model mismatch or clamped effort stops the affected dispatch; unknown effective routing leaves required route proof UNVERIFIED.
- Workers coordinate execution. The shared Parallel Work And Subagents rules continue to govern permissions, isolation, integration and proof; consultation rules remain separate.

### Codex Only: MCP Discovery Discipline

- **Hard Rule — Codex's initial visible tool list is incomplete in this stack.** Do not treat absence from the native/callable startup list as proof an MCP capability is unavailable.
- For brokered DevStack MCP, follow **MCP Server Reference**: use `tool_search` if needed, call broker `retrieve_tools`, then inspect `call_with`, schema, risk, and sensitivity before passing the exact returned `name` through the exact returned `call_with` wrapper, such as `call_tool_read` when that is what discovery returns. If the returned schema is lossy, obtain a current lossless schema through the documented read surface before calling. Never synthesize a name from separate server or tool fields.
- Codex deltas: configured direct Hot supplements shared `mcpproxy`, whose active aliases are `stack-core` → `broker-tools` and `finance-cc` → `markets`. `trading-readonly` and other retained groups are not extra default routes; `task-control` and `orchestration-control` broker entries are disabled. DeepWiki is brokered; direct-only `agy-bridge`, `computer-use`, and `node_repl` require their own active route proof. `mcp-run`, `/v0/groups/agy/mcp`, and Chunkhound remain retired. MCP Server Reference owns the full routing rules.
- Broker identity, owner, version, endpoint, and candidate status are runtime facts. In a proven broker session, authenticated management tools such as `quarantine_security` may be model-visible; visibility does not grant authority, and operation risk, managed quarantine, scoped-token restrictions, and the explicit unquarantine gate still apply. Do not upgrade, repoint, baseline-refresh, or cut over automatically. Treat `/mcp/all` as unsupported unless owner/runtime proof explicitly provides an isolated, non-production route; never invent or enable it, and report an absent or unsupported route as `UNAVAILABLE`.
- Consultant-support tools discovered through brokered `stack-core` support review/research/code-intel workflows but do not replace the consultation split: Gemini-family via `agy-bridge`, GPT/Codex-family via `codex-mcp-server`.

### Codex Only: Memory Checkpoints

- Treat Codex hook availability as runtime-specific. Verify `~/.codex/hooks.json`, current session context, or the project overlay before relying on SessionStart, Stop, or PreToolUse behavior.
- For current custom hook/skill build status, use the **Hook Event Verification** guidance and live runtime config rather than older brainstorming notes.
- At natural breakpoints when the session changes direction or completes a meaningful subtask, checkpoint durable lessons only to a currently authorized owning memory surface or the project's existing evidence/handoff artifact. Basic Memory is retired; do not restore it or substitute a new service automatically.
- Codex currently uses instruction- or skill-driven Hindsight checkpoints rather than assuming Claude's hook automation. Use the same purpose-bank registry and explicit bank/tag contract.

### Codex Only: Command Safety Rules

- Treat the shared **Shell Risk Screening** section in Shared Core as the canonical policy for dangerous shell actions.
- Consultation discipline, preamble, advisory treatment, stateful follow-up, Codex read-only sandbox, model/effort rules, and skip conditions live in **Ensemble Consultation**. Codex routes Gemini/Antigravity through directly exposed `agy-bridge` MCP tools: use `delegate` for bounded checks and `adversarial_review` for high-value review. If those direct tools are absent from the active session, report `ROUTE_UNAVAILABLE`; do not substitute `mcp-run`, the retired `/v0/groups/agy/mcp` route, or guessed broker names. GPT/Codex uses `codex-mcp-server` only for allowed high-stakes review, with `review` preferred.
- Keep review, tests, and proof explicit before completion.
- When OpenAI platform behavior matters, prefer official OpenAI docs and the OpenAI Docs MCP over recalled syntax or third-party summaries.
- Keep local Codex behavior distinct from Codex cloud behavior; do not import cloud-task assumptions into local Codex instructions without stating that they are local design choices.
- Treat shell execution as a high-risk local surface that needs explicit sandboxing or allow/deny controls.

> **Extension point:** Project-specific Codex runtime layers go here.

### OpenCode Only

- Use the active OpenCode launcher/profile, native permissions, available skills, and tool schemas. Its configured vault launcher supplies `AGENTS.md`; configuration presence is not session-loading proof.
- Use the profile's OpenCode MCP names and configured Hot/broker routes; discover exact identities before calls. Do not copy Claude or Codex tool spellings, hook paths, worker models, or approval flags. Preserve the launcher's containment and plugins.
- Choose workers only through a supported OpenCode dispatch surface and current project/skill policy; record requested and observed routes separately. Do not apply Codex-native worker arguments or Claude's Sonnet selector to OpenCode.

### AGY CLI Only

- AGY CLI may be the primary agent for Ryan's authorized coding/research work. A primary CLI session is distinct from an advisory `agy-bridge` consultant call; the latter retains Ensemble Consultation's read-only role and preamble.
- Use native project `GEMINI.md`/`AGENTS.md` discovery and current CLI configuration. Verify which files and MCP tools the session loaded; do not assume the older global/IDE profile is active. Use configured tool identities; do not assume direct Hot exists.
- Proceed with ordinary scoped, reversible reads, edits, and tests already authorized by the task. Preserve protected-path, destructive-action, credential, and actual runtime approval gates. A plan flag, sandbox flag, or prose rule proves only its observed scope; do not claim all tools are read-only or invent worker/model arguments.

### Muse Only

- Muse reads project `AGENTS.md`, with native `CLAUDE.md` fallback. Optional personal rule/skill imports and installed files are not proof of current loading; verify the actual session and active configuration.
- Use Muse's native tools, configured Hot/broker routes, permissions, and available model/worker schema. Do not inherit Claude's Sonnet selector, Codex's worker arguments, or another client's hook registration assumptions.
- Surface recognition does not create a live skill/hook/config writer. Preserve native approval and write restrictions, exact broker discovery, project boundaries, and source-first generated-root updates.
