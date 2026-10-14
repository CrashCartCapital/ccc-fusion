# Codex runtime

Pack ID: `PK-RUNTIME-CODEX`.

Read this generated pack only after the compact root catalog identifies a strong trigger.

### Execution Discipline

- Follow the target repo's project-local git model for branches, worktrees, commits, and generated roots. For non-vault code repos, the shared **Git And Repo Management** component is the default model; for `KnR-Vault`, the vault overlay stays stricter and excludes that component.
- Prefer `~/.codex/skills/`, Taskfile, shell, and documented SSOT notes over vendor-specific runtime lore.
- Prefer deterministic guardrails in hooks, scripts, templates, and repo tooling over prose expansion in the root file.

### Codex Worker Model Tiering

- Before Codex delegation, load `codex-spec-orchestrator` and follow its current worker eligibility, model and effort policy. For this workflow, it takes precedence over conflicting legacy guidance in `codex-model-router`, including that router's Luna coding fast path.
- Current policy uses `gpt-6-astra` leadership at a supported task-matched effort, or `gpt-6.1-sol` leadership at `max`, with `gpt-6.1-sol` workers at task-matched effort. Luna is reserved for the skill's narrowly permitted read-only, non-coding work; never use it for coding, code review or required acceptance/proof. Follow the skill's exact effort limits and verify caller support. Do not change the current parent model automatically.
- Record declared, requested and effective child model/effort separately. A requested model does not override a named role's fixed configuration. Use a supported configurable worker route when necessary. A known model mismatch or clamped effort stops the affected dispatch; unknown effective routing leaves required route proof UNVERIFIED.
- Workers coordinate execution. The shared Parallel Work And Subagents rules continue to govern permissions, isolation, integration and proof; consultation rules remain separate.

### MCP Discovery Discipline

- **Hard Rule — Codex's initial visible tool list is incomplete in this stack.** Do not treat absence from the native/callable startup list as proof an MCP capability is unavailable.
- For brokered DevStack MCP, follow **MCP Server Reference**: use `tool_search` if needed, call broker `retrieve_tools`, then inspect `call_with`, schema, risk, and sensitivity before passing the exact returned `name` through the exact returned `call_with` wrapper, such as `call_tool_read` when that is what discovery returns. If the returned schema is lossy, obtain a current lossless schema through the documented read surface before calling. Never synthesize a name from separate server or tool fields.
- Codex deltas: configured direct Hot supplements shared `mcpproxy`, whose active aliases are `stack-core` → `broker-tools` and `finance-cc` → `markets`. `trading-readonly` and other retained groups are not extra default routes; `task-control` and `orchestration-control` broker entries are disabled. DeepWiki is brokered; direct-only `agy-bridge`, `computer-use`, and `node_repl` require their own active route proof. `mcp-run`, `/v0/groups/agy/mcp`, and Chunkhound remain retired. MCP Server Reference owns the full routing rules.
- Broker identity, owner, version, endpoint, and candidate status are runtime facts. In a proven broker session, authenticated management tools such as `quarantine_security` may be model-visible; visibility does not grant authority, and operation risk, managed quarantine, scoped-token restrictions, and the explicit unquarantine gate still apply. Do not upgrade, repoint, baseline-refresh, or cut over automatically. Treat `/mcp/all` as unsupported unless owner/runtime proof explicitly provides an isolated, non-production route; never invent or enable it, and report an absent or unsupported route as `UNAVAILABLE`.
- Consultant-support tools discovered through brokered `stack-core` support review/research/code-intel workflows but do not replace the consultation split: Gemini-family via `agy-bridge`, GPT/Codex-family via `codex-mcp-server`.

### Memory Checkpoints

- Treat Codex hook availability as runtime-specific. Verify `~/.codex/hooks.json`, current session context, or the project overlay before relying on SessionStart, Stop, or PreToolUse behavior.
- For current custom hook/skill build status, use the **Hook Event Verification** guidance and live runtime config rather than older brainstorming notes.
- At natural breakpoints when the session changes direction or completes a meaningful subtask, checkpoint durable lessons only to a currently authorized owning memory surface or the project's existing evidence/handoff artifact. Basic Memory is retired; do not restore it or substitute a new service automatically.
- Codex currently uses instruction- or skill-driven Hindsight checkpoints rather than assuming Claude's hook automation. Use the same purpose-bank registry and explicit bank/tag contract.

### Command Safety Rules

- Treat the shared **Shell Risk Screening** section in Shared Core as the canonical policy for dangerous shell actions.
- Consultation discipline, preamble, advisory treatment, stateful follow-up, Codex read-only sandbox, model/effort rules, and skip conditions live in **Ensemble Consultation**. Codex routes Gemini/Antigravity through directly exposed `agy-bridge` MCP tools: use `delegate` for bounded checks and `adversarial_review` for high-value review. If those direct tools are absent from the active session, report `ROUTE_UNAVAILABLE`; do not substitute `mcp-run`, the retired `/v0/groups/agy/mcp` route, or guessed broker names. GPT/Codex uses `codex-mcp-server` only for allowed high-stakes review, with `review` preferred.
- Keep review, tests, and proof explicit before completion.
- When OpenAI platform behavior matters, prefer official OpenAI docs and the OpenAI Docs MCP over recalled syntax or third-party summaries.
- Keep local Codex behavior distinct from Codex cloud behavior; do not import cloud-task assumptions into local Codex instructions without stating that they are local design choices.
- Treat shell execution as a high-risk local surface that needs explicit sandboxing or allow/deny controls.

> **Extension point:** Project-specific Codex runtime layers go here.
