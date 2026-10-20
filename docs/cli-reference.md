# CLI Reference

[← Docs index](./README.md)

Fusion’s command-line interface is exposed through the `fn` command.

<!--
FNXC:AgentTools 2026-06-29-22:31:
The published CLI/pi extension must document its agent-facing workflow authoring surface so operators know agents can inspect, create, update, configure, and delete custom workflows without using the dashboard editor.

FNXC:AgentTools 2026-06-30-09:25:
The extension docs must list workflow selection and task-creation forwarding alongside CRUD/settings tools so operators do not assume only discovery and selection exist or that agents may reroute arbitrary tasks.

FNXC:WorkflowCli 2026-07-12-00:00:
Workflow authors need a published CLI dry-run that validates the same IR contract as create/update while performing zero persistence, so scripts can fail before attempting a save.
-->

## CCC request-to-code qualification branch

This surface is implemented on `agent/request-to-code-v3`; it does not qualify the global CLI or complete product. The [fresh repaired live spec](./plans/request-to-code-v3/repaired-live-spec-2026-10-20.md) passed admission/idempotency, checked question display, answer and revision 2 continuation, then failed research with `CCC_PLANNING_ITERATION_CAP`. The fixed code is visible through both human and JSON status. Status exit 0 means inspection succeeded; its reported failed state remains authoritative. [Installed qualification](./plans/request-to-code-v3/repaired-installed-spec-ready-2026-10-20.md) and [source validation](./plans/request-to-code-v3/decision-context-validation-2026-10-20.md) are separate evidence. The receipt is consumed by this terminal run; no reset or retry occurred. New authority must have at least 6h20m admission headroom. Control, build, dashboard and main remain gated.

```text
fn plan start --project ID --request-file PATH --mode spec|build --budget-profile standard|large --authority-receipt PATH --confirm-authority SHA256 [--actor NAME] [--json]
fn plan status RUN_ID [--project ID] [--json]
fn plan pause|resume|cancel RUN_ID [--project ID] [--actor NAME] [--reason TEXT] [--json]
fn plan answer RUN_ID --question-id ID (--answer TEXT | --answer-file PATH) [--project ID] [--actor NAME] [--json]
```

`start` performs native authority, budget, exact-model, runtime and disposable-target admission. Live execution requires an unused, unexpired receipt for the exact installed runtime and an operator-typed digest. Never use CCC-Fusion itself as the live build target. `plan build` and `plan budget` are separate unsupported future verbs; build-mode admission uses `start --mode build`.

`--json` prints one `ccc-planning.cli.v1` line. Exit0 means success, exit1 semantic refusal, exit2 `PLAN_USAGE`. A completed state requires validated native completion evidence; a completed build also requires its proof certificate. `answer` accepts the clarification and advances revision. Duplicate pause/cancel preserve idempotency.

When a decision is awaited, `status` includes its question and choices after checking the immutable artifact's digest and schema. Human output escapes control characters and shows the `answer` command; use the decision ID shown by the current revision. The `stages` labels describe artifact publication: `committed` means that stage has published artifacts, not that its full gate passed. Completed-run evidence is checked separately.

Latest source confirms pause/cancel only after the recorded control sequence has confirmed descendant shutdown and released ownership. Resume reports the durable resumed state and may acquire a new lease. `CCC_PLANNING_CONTROL_PENDING` means the request was recorded but shutdown/release was not confirmed within the bounded wait, or a newer control superseded it; do not read that refusal as a successful pause/cancel. The current installed trial returned CONTROL_PENDING and parked the workflow manually because one aborted provider call remains dispatched_unknown. Successful active-control settlement is not proved, and the guard must not be weakened to claim it.

## Published agent extension workflow tools

The published `@runfusion/fusion` CLI bundle also exposes the pi extension tool surface used by external agents. Alongside task and coordination helpers, agents can now author and manage workflow definitions:

- `fn_workflow_list` / `fn_workflow_get` — discover built-in and custom workflows and inspect a workflow's IR before editing.
- `fn_workflow_validate` — dry-run validate a workflow IR without creating or mutating it. It accepts an existing workflow id or inline IR through the tool surface and returns the same typed validation errors that create/update would reject.
- `fn_workflow_create` / `fn_workflow_update` — create or revise custom workflow definitions through Fusion's central workflow validator. Built-in definitions are read-only, and broader-than-default column permission bindings require explicit policy-escalation confirmation.
- `fn_workflow_settings` — read and write typed per-project values for a workflow's declared settings. `get` returns stored and engine-effective values; `set` validates atomically and treats `null` as deleting a stored override.
- `fn_workflow_delete` — delete custom workflows; built-in workflows remain protected.
- `fn_trait_list` — list the column trait vocabulary used when authoring workflow columns.
- `fn_workflow_select` — assign a workflow to the current task in task-bound lanes or to an explicit `task_id` when the lane has no ambient task. Published/pi extension calls, dashboard chat/planning, and no-task heartbeat lanes must pass `task_id`; executor paths may omit it only for the task currently under execution.
- `workflow_id` on task creation/delegation tools — create or delegate a task onto a real workflow id from the start.

Agents should still use `fn_workflow_select` only when the user explicitly requested that workflow or when assigning a workflow to a task they created; they must not reroute arbitrary existing tasks just because another workflow appears more suitable. Prompt-injectable lanes strip workflow approval-bypass flags during `fn_workflow_create` / `fn_workflow_update`; executor-owner paths are the only authoring path that may preserve those flags.

## Runtime task-document publication

`fn_task_document_write` is an agent-extension/runtime tool, not an `fn task` binary subcommand. Task-bound lanes supply `key`, `content`, optional `author`, and optional `expected_revision` / `expected_content_hash`; dashboard chat and planning use the same fields plus required `task_id` for explicit cross-task publication.

For safe publication, first call `fn_task_document_read`, then write with the returned revision and hash:

```json
{
  "task_id": "FX-002",
  "key": "evidence",
  "content": "rebased evidence",
  "expected_revision": 3,
  "expected_content_hash": "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
}
```

Revision zero means create only if absent. On success the tool returns the new revision and content hash. A stale expectation returns an error result with code `TASK_DOCUMENT_PRECONDITION_FAILED` and current revision/hash; re-read, reconcile the newer content, and submit a deliberate rebased write. The tool never retries or overwrites automatically. Omitting both expectations retains the legacy unconditional contract. These ordinary tools reject archived parents; there is no `allowArchived` tool parameter.

### Operator API: append to a retained archived document

Archived correction publication is an authenticated HTTP API, not an `fn` binary subcommand or agent tool. It requires active daemon bearer authentication; Fusion launched with `--no-auth` returns `403`. First read the exact current revision/hash, then submit only the suffix:

```bash
BASE=http://127.0.0.1:4040/api
TASK=FX-DISPOSABLE
KEY=docs
TOKEN="$FUSION_DAEMON_TOKEN"

curl -fsS -H "Authorization: Bearer $TOKEN" \
  "$BASE/tasks/$TASK/documents/$KEY" > /tmp/fusion-current-document.json

REVISION=$(jq -r .revision /tmp/fusion-current-document.json)
CONTENT_HASH=$(jq -r .contentHash /tmp/fusion-current-document.json)

curl -fsS -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  "$BASE/tasks/$TASK/documents/$KEY/archived-publications" \
  --data "$(jq -n \
    --arg appendContent 'Correction text' \
    --arg expectedContentHash "$CONTENT_HASH" \
    --arg author 'operator' \
    --arg reason 'Correct retained evidence' \
    --argjson expectedRevision "$REVISION" \
    '{appendContent, expectedRevision, expectedContentHash, author, reason}')"
```

Fusion constructs `existing content + "\n\n" + appendContent`; callers cannot send replacement `content` or metadata. Responses are `201` on committed append, `400` for malformed/unknown fields, `403` when the privileged capability is unavailable, `404` for a missing archived parent/document, and `409` for non-archived/inconsistent state or stale CAS. On `409 TASK_DOCUMENT_PRECONDITION_FAILED`, re-read current content/revision/hash, verify whether the correction is still needed, and submit a newly rebased append; never retry the stale body unchanged. In multi-project operation, use the same project selector as other task APIs so every read and publication resolves within one project.

## Workflow commands

```bash
fn workflow validate <id> [--json]
fn workflow validate --file <path> [--json]
```

`fn workflow validate` runs the server-side workflow IR dry run without creating, updating, deleting, or emitting workflow events. The command exits `0` when the IR is valid, exits non-zero for invalid IR or usage errors, and `--json` prints `{ "valid": true }` or `{ "valid": false, "errors": [...] }` for automation.

## Global Usage

```bash
fn <command> <subcommand> [options]
```

### Global options

| Option | Description |
|---|---|
| `--project <name>`, `-P <name>` | Target a specific registered project. |
| `--help`, `-h` | Show help output. |

### Project resolution order

When `--project` is not supplied, Fusion resolves project context in this order:

1. Explicit `--project` flag
2. Default project (set via `fn project set-default <name>`)
3. Current-directory auto-detection (`.fusion/project.json` lookup upward; legacy `fusion.db` is recognized only for migration)

---

## `fn init`

Initialize a new Fusion project in the current directory.

```bash
fn init
fn init --name my-project --path /absolute/path/to/project
```

When the target directory is not already a Git repository, Fusion initializes
minimal Git metadata during registration so task worktrees can be created. Use
`fn init --git` only when you also want Fusion to create the explicit starter
commit used by that flag.

During fresh initialization, Fusion also installs the bundled `fusion` skill into supported local agent homes when the target skill does not already exist:

- `~/.claude/skills/fusion`
- `~/.codex/skills/fusion`
- `~/.gemini/skills/fusion`

`fn init` is non-destructive for these installs:
- Existing `fusion` skill directories are preserved (not overwritten).
- Per-target filesystem/permission failures are reported as warnings and do not fail project initialization.

---

## `fn onboard`

Run the interactive CLI onboarding wizard. It walks through central DB setup,
API-key provider setup, optional first-project init, core settings defaults, and
a short next-steps tour. Each step can be individually skipped while staying in
the onboarding flow.

```bash
fn onboard
fn onboard --force
fn --skip-onboarding dashboard
FUSION_SKIP_ONBOARDING=1 fn dashboard
```

| Option | Description |
|---|---|
| `--force` | Re-run onboarding even when `cliOnboardingCompletedAt` is already set. |
| `--skip-onboarding` | Global escape hatch that bypasses onboarding auto-launch for this invocation. |
| `FUSION_SKIP_ONBOARDING` | Environment-variable escape hatch (`1`, `true`, `yes`, or `on`) that bypasses onboarding auto-launch. |

On successful completion, Fusion records `cliOnboardingCompletedAt` in global
settings.

Auto-launch behavior: before interactive commands, Fusion auto-launches onboarding
only when the central DB at `getDefaultCentralDbPath()` is missing and CLI
onboarding has not already completed. Auto-launch is skipped for `serve`,
`daemon`, non-TTY runs, `--skip-onboarding`, `FUSION_SKIP_ONBOARDING`, and once
`cliOnboardingCompletedAt` is set.

Backward-compatibility guard: existing setups are never blocked — when central DB
already exists (including the central-DB + registered-project case), or when the
CLI onboarding completion marker exists even if the central DB step was skipped,
onboarding does not auto-launch.

---

## `fn update`

<!--
FNXC:UpdateChannels 2026-07-19-16:20:
User-facing update-channel contract: `--channel` persists the chosen track to the shared `updateChannel` global setting; stable resolves the npm `latest` dist-tag only while beta resolves the newer of `latest` and `beta`; switching beta → stable never downgrades and `--force` is the sole explicit downgrade path; installs always pin the exact resolved version, never a dist-tag.
Keep this comment in sync with packages/cli/src/commands/update.ts when the contract changes.
-->

Check for and install the latest `@runfusion/fusion` CLI release from npm, on the configured release channel.

```bash
fn update
fn update --check
fn update --global
fn update --json
fn update --channel beta      # switch to the beta track and update onto it
fn update --channel stable    # switch back to stable (no downgrade; see --force)
fn update --channel stable --force   # explicit downgrade onto the current stable
fn upgrade
```

| Option | Description |
|---|---|
| `--check` | Check only. Does not install. Exit code `1` when an update is available. |
| `--global` | Explicitly install globally (`npm install -g @runfusion/fusion@<version>`). This is the default behavior. |
| `--json` | Output machine-readable status: `currentVersion`, `latestVersion`, `updateAvailable`, `updated`, `channel`. |
| `--channel <stable\|beta>` | Select the release track and persist it to global settings (`updateChannel`), shared with the dashboard and desktop updater. `stable` follows the npm `latest` dist-tag; `beta` follows the newer of `latest` and `beta`. |
| `--force` | Install the resolved channel target even when it is not newer than the current version — the explicit beta → stable downgrade path. |

Unknown options and positional arguments are rejected with an error and non-zero exit code. Repeating any option, including `--channel`, is also rejected rather than silently choosing a value.

If your installed CLI predates `--channel`, bootstrap onto beta with `npm install -g @runfusion/fusion@beta`. Once installed, use `fn update --channel beta` to persist the beta track.

`fn upgrade` is an alias for `fn update`. Installs always pin the exact resolved version rather than a dist-tag, so a beta-channel install can never silently land on stable (or vice versa).

---

## `fn research`

Manage persisted research runs from the CLI.

```bash
fn research create --query "Compare sqlite WAL vs rollback journal"
fn research create --query "Rust async runtime trade-offs" --wait --max-wait-ms 120000
fn research list --status failed --limit 20
fn research show RR-001
fn research export RR-001 --format json --output ./artifacts/research-RR-001.json
fn research cancel RR-001
fn research retry RR-001 --json
```

| Subcommand | Description |
|---|---|
| `fn research create --query <text> [--wait] [--max-wait-ms <ms>] [--json]` | Create a run and optionally wait for completion. |
| `fn research list \| ls [--status <status>] [--limit <n>] [--json]` | List recent runs (statuses: `queued`, `running`, `cancelling`, `retry_waiting`, `completed`, `failed`, `cancelled`, `timed_out`, `retry_exhausted`). |
| `fn research show <run-id> [--json]` | Show one run with timestamps, summary, and error details. |
| `fn research export <run-id> [--format <json\|markdown\|pdf>] [--output <path>] [--json]` | Export run results and persist an export record. |
| `fn research cancel <run-id> [--json]` | Request cancellation for an active run. |
| `fn research retry <run-id> [--json]` | Create a new retry run from a `failed`/`timed_out` run when lifecycle marks it retryable. |

### Research error behavior (`fn research`)

`fn research` returns structured failures with machine-readable codes. The extension/tool-side equivalents are lowercase aliases in payload metadata (`feature-disabled`, `missing-credentials`, `provider-unavailable`, `invalid-transition`, `retry-exhausted`, `non-retryable-provider-error`).

- Feature disabled → `FEATURE_DISABLED` / `feature-disabled`
- Missing credentials → `MISSING_CREDENTIALS` / `missing-credentials`
- Provider unavailable/cooldown → `PROVIDER_UNAVAILABLE` / `provider-unavailable`
- Invalid cancel/retry transition → `INVALID_TRANSITION` / `invalid-transition`
- Retry budget exhausted → `RETRY_EXHAUSTED` / `retry-exhausted`
- Non-retryable provider failure → `NON_RETRYABLE_PROVIDER_ERROR` / `non-retryable-provider-error`

Examples:

```bash
# Feature disabled / setup guard
fn research create --query "compare x y" --json

# Missing credentials / provider unavailable
fn research create --query "latest node lts" --json

# Invalid transition (run already terminal)
fn research cancel RR-001 --json

# Retry exhausted / non-retryable provider error
fn research retry RR-001 --json
```

---

## `fn experiment finalize`

Group kept experiment-session commits into reviewable branches that share a merge-base with your integration branch. This command consumes a finalized experiment session produced by the experiment executor and can either preview the finalize plan or create branches.

```bash
fn experiment finalize ES-001
fn experiment finalize ES-001 --dry-run
fn experiment finalize ES-001 --dry-run --json
fn experiment finalize ES-001 --summary "Finalize experiment branches for review"
fn experiment finalize ES-001 --plan-file ./plan-override.json
```

| Option | Description |
|---|---|
| `<sessionId>` | Required positional session ID to finalize. |
| `--integration-branch <name>` | Integration branch used for merge-base calculation (default: `main`). |
| `--dry-run` | Preview the finalize plan without creating branches. |
| `--json` | Emit machine-readable output (`{ plan }` for dry-run, `{ result }` for finalize). |
| `--summary <text>` | Optional finalize summary stored with the session result. |
| `--plan-file <path>` | JSON file containing a plan override payload. |

| Exit code | Meaning |
|---|---|
| `0` | Success. |
| `1` | Generic error. |
| `2` | `state_error`. |
| `3` | `no_kept_runs`. |
| `4` | `plan_error`. |
| `5` | `merge_base_error`. |
| `6` | `cherry_pick_conflict` (also prints `{ groupId, commit, stderr }` JSON to stderr). |
| `7` | `branch_exists`. |

For plan-override schema, finalize algorithm details, and the full error taxonomy (including HTTP-status and CLI-exit mappings), see [`docs/research/experiment-finalize.md`](./research/experiment-finalize.md).

---

## `fn dashboard`

Start the web dashboard (default port `4040`, bound to `127.0.0.1`).

```bash
fn dashboard
fn dashboard --port 5050
fn dashboard --host 0.0.0.0                # expose on LAN (use with care)
fn dashboard --token fn_yourStaticToken    # reuse a fixed token
fn dashboard --no-auth                     # disable bearer auth (local only)
fn dashboard --interactive
fn dashboard --paused
fn dashboard --dev                       # development-mode dashboard + engine
fn dashboard --no-engine                 # dashboard/API only
fn dashboard --lang zh-TW                   # force a UI locale for this run
```

The terminal UI is localized. `--lang <code>` (one of `en`, `zh-CN`, `zh-TW`,
`fr`, `es`, `ko`) takes precedence over the saved dashboard language setting and the
`LC_ALL`/`LC_MESSAGES`/`LANG`/`LANGUAGE` environment. See
[Localization contributor guide](./i18n-contributing.md).

| Option | Description |
|---|---|
| `--port`, `-p` | Dashboard HTTP port (default `4040`). |
| `--host` | Host to bind (default `127.0.0.1`, localhost only). Pass `0.0.0.0` to expose on all interfaces. |
| `--token <token>` | Bearer token to use. Default: `$FUSION_DASHBOARD_TOKEN` → `$FUSION_DAEMON_TOKEN` → auto-generated. |
| `--no-auth` | Disable bearer-token auth. Not recommended when binding to `0.0.0.0`. |
| `--paused` | Start with the engine paused (automation disabled). |
| `--interactive` | Interactive port selection. |
| `--dev` | Start dashboard in development mode. The AI engine still starts unless `--no-engine` is also passed. |
| `--no-engine` | Start dashboard/API only with no AI engine, planning, or scheduler runtime. |

### Interactive Terminal UI (TTY Mode)

When running in an interactive terminal (TTY), `fn dashboard` starts an
interactive TUI with sectioned views for system status, logs, settings, and
remote-access controls.

Remote controls are available inside **Interactive → Settings** in the detail pane.
Remote actions support:
- Switching active provider (`tailscale` / `cloudflare`) and explicit activation
- Manual tunnel lifecycle (`start` / `stop`)
- Persistent token regeneration (masked token display)
- Short-lived token generation with TTL input and expiry display
- URL + QR hand-off (always shows full authenticated URL)

> ⚠️ Remote URL/QR payloads include tokenized query data. Treat them like credentials and avoid sharing them in screenshots/chat/logs. Prefer short-lived links for ad-hoc phone login.

Settings pane navigation and editing:
- `Tab` switches focus between the settings list and the detail/edit pane.
- In the settings list, `↑`/`↓` or `k`/`j` moves the selected setting.
- In the detail/edit pane, `←`/`→` or `h`/`l` cycles enum values such as **Remote Provider**; `Space` toggles booleans; `+`/`-` adjusts numbers.

Remote action keys in Settings detail pane:
- `C` activate selected provider
- `V` start tunnel
- `X` stop tunnel
- `P` regenerate persistent token
- `L` enter TTL input mode and generate short-lived token
- `U` generate authenticated URL hand-off
- `K` request QR payload hand-off
- `R` refresh remote status/snapshot

Engine/runtime remote tunnel semantics used by dashboard + serve + TUI:
- Lifecycle states: `stopped → starting → running → stopping` (or terminal `failed`)
- Start/stop is process-supervised (`spawn`, `SIGTERM`, 5s default timeout, then `SIGKILL`)
- Provider switch is stop-first: the current provider is fully stopped before target startup is attempted
- Failed switch/start emits explicit failure status (`switch_failed` / `invalid_config` / `start_failed`) and never runs both providers concurrently
- Status/log subscribers receive redacted events (token-bearing args/env/log text masked)

QR hand-off behavior in TUI:
- `format="text"`: renders the text payload directly
- `format="image/svg"`: does not render raw SVG in terminal; shows the authenticated URL, expiry metadata, and a fallback instruction to open the URL on phone/browser

On startup, the TUI opens on the **System** section by default so you can
immediately see host/port and access-token details.

Mouse reporting auto-toggles with focus on the main screen: selecting
**Logs** enables wheel scrolling, while selecting **System** turns mouse
reporting back off so native click-drag text selection works.

**Keyboard Navigation:**

| Key | Action |
|---|---|
| `1-5` | Switch to tab by number |
| `n` or `→` | Next tab |
| `p` or `←` | Previous tab |
| `r` | Refresh stats (in Utilities tab) |
| `c` | Clear logs (in Utilities tab) |
| `t` | Toggle engine pause (in Utilities tab) |
| `?` or `h` | Toggle help overlay |
| `q` | Quit |
| `Ctrl+C` | Force quit |

**Logs Tab Navigation:**

| Key | Action |
|---|---|
| `↑` or `k` | Move selection to older log entry |
| `↓` or `j` | Move selection to newer log entry |
| `Home` | Jump to first log entry |
| `End` | Jump to last log entry |
| `Enter`, `Space`, or `e` | Toggle expanded view for selected entry |
| `Esc` | Close expanded view |
| `w` | Toggle wrap mode (long messages wrap vs. truncate) |
| `f` | Cycle severity filter (`all → info → warn → error → all`) |

The Logs list uses a scrollable viewport across the full in-memory ring buffer.
As long as an entry is still inside the buffer, you can reach it with
`↑`/`↓` (or `k`/`j`) and jump to absolute bounds with `Home`/`End`.

Severity filtering is a view-only control for the current Logs pane. Cycling with
`f` narrows the rendered list to the selected level (`info`, `warn`, or `error`),
but all entries remain in the ring buffer and are shown again when you return to
`all`.

In wrapped mode, long log messages are displayed with word wrapping. Long
unbroken tokens (such as URLs or stack traces) are hard-wrapped at the
available width. In expanded view, the full message is shown with complete
wrapping for inspection.

During interactive TTY mode, streamed runtime text (including merge-session
agent output) is routed into the Logs tab as stable line entries instead of
being written directly into the alternate-screen terminal surface.

In non-TTY mode (CI, piped output, scripts), the dashboard falls back to
plain console output to maintain compatibility with automated workflows.

### Authentication

Unless `--no-auth` is passed, the dashboard API (including the terminal
WebSocket) is protected by a bearer token. On first authenticated startup,
Fusion resolves a token via the daemon-token manager and persists it in the
existing global settings file (`~/.fusion/settings.json`, owner-only when
supported). Later dashboard startups reuse the same stored token unless you
explicitly override it.

On startup, Fusion prints both the resolved token and a click-to-open URL that
embeds `?token=<token>`:

```
fn dashboard
────────────────────────
→ http://localhost:4040
Auth:    bearer token required
Token:   fn_8f3a...
Open:    http://localhost:4040/?token=fn_8f3a...
         (the browser stores the token so you only need to click once)
```

On first visit the dashboard captures the token from the URL into
`localStorage` (key `fn.authToken`) and strips it from the visible URL so the
secret does not end up in browser history. Subsequent loads (including
closing and reopening the tab) reuse the stored token.

Precedence when resolving the token:

1. `--no-auth` (disables auth middleware entirely)
2. `--token <token>` flag
3. `FUSION_DASHBOARD_TOKEN` environment variable
4. `FUSION_DAEMON_TOKEN` environment variable (back-compat with `fn daemon`)
5. Stored token in `~/.fusion/settings.json`
6. New generated token persisted to `~/.fusion/settings.json` (first authenticated run)

To override defaults without changing stored settings, export one of the env vars:

```bash
export FUSION_DASHBOARD_TOKEN=fn_my_override_token
fn dashboard
```

To revoke/reset access, choose the behavior you want:
- **Temporary override:** set `--token` / env var for the current run.
- **Persistent reset:** clear `daemonToken` from `~/.fusion/settings.json` (or rotate it via `fn daemon --token-only`/token rotation workflow), then restart dashboard.
- **Client logout:** clear `fn.authToken` in browser localStorage so clients must re-authenticate with the current server token.

### Optional provider: Factory AI via Droid CLI

When the published CLI bundle includes the vendored `@fusion/droid-cli` extension, users can enable **Factory AI — via Droid CLI** in **Settings → Authentication**.

Requirements:
- a working Droid CLI binary (`droid` on `PATH` by default, or a custom plugin `droidBinaryPath`)
- successful local login (`droid auth login`)
- Fusion restart after toggling the provider on (to reload extensions)

Authentication status checks in **Settings → Authentication** use the same effective Droid binary path as the Droid runtime plugin, so custom binary-path installs are detected correctly.

---

## `fn serve`

Start Fusion as a headless node (API server + AI engine, no frontend UI).

```bash
fn serve [--port <port>] [--host <host>] [--paused] [--daemon]
fn serve --interactive
```

| Option | Description |
|---|---|
| `--port`, `-p` | Port for the API server (default `4040`). |
| `--host` | Host to bind (default `127.0.0.1`, localhost only). Pass `0.0.0.0` to expose on all interfaces. |
| `--paused` | Start with engine paused (automation disabled). |
| `--interactive` | Interactive port selection. |
| `--daemon` | Enable bearer token authentication for CLI client connections. |

`fn serve` uses the same project-scoped Remote Access manager as `fn dashboard`.
When remote access is enabled/configured, the headless server exposes `/api/remote/*`
control/status endpoints and applies the same hybrid token validation rules for
remote routes (persistent token + optional short-lived token registry).

Headless operators should use the same lifecycle/API flow as dashboard mode:

- `POST /api/remote/provider/activate`
- `POST /api/remote/tunnel/start`
- `POST /api/remote/tunnel/stop`
- `GET /api/remote/status`
- `POST /api/remote-access/auth/login-url`

`GET /remote-login?rt=<token>` is intentionally public for phone-link handoff,
but token validity is still enforced server-side.

For end-to-end setup, risk guidance, and troubleshooting, see
**[docs/remote-access.md](./remote-access.md)**.

For programmatic consumers, these endpoints map to the engine tunnel manager contract:
- `getStatus()` for current snapshot
- `start(provider, config)` / `stop()` / `switchProvider(...)`
- subscription hooks for live status and log updates (used by stream/poll clients)

---

## `fn daemon`

Start Fusion daemon (API server + AI engine, always requires bearer token authentication).

```bash
fn daemon [--port <port>] [--host <host>] [--token <token>] [--paused] [--interactive] [--token-only]
```

| Option | Description |
|---|---|
| `--port`, `-p` | Port for the daemon server (default: auto-assigned). |
| `--host` | Host to bind (default `127.0.0.1`, localhost only). Pass `0.0.0.0` to expose on all interfaces. |
| `--token` | Set a specific daemon token. If not provided, a random token is generated and printed. |
| `--paused` | Start with engine paused (automation disabled). |
| `--token-only` | Only generate/show the token without starting the server. |
| `--interactive` | Interactive port selection. |

---

## `fn desktop`

<!--
FNXC:DesktopCLI 2026-06-21-12:00:
`fn desktop` now starts the same local AI engine lifecycle as CLI dashboard mode by default.
Document `--paused` as automation-paused startup and explicitly note that desktop does not expose a `--no-engine` mode so users do not infer dashboard-only flags exist here.

FNXC:DesktopCLI 2026-07-01-21:12:
Installed `fn desktop` / `fusion desktop` must launch packaged desktop runtime assets instead of treating the shell cwd as a Fusion source checkout. This keeps unrelated invalid JSON in user directories from blocking desktop startup; `--dev` is the explicit source-checkout path.
-->

Launch the Fusion desktop app (Electron) with a local AI engine running by default, mirroring `fn dashboard` engine-on startup. In normal installed usage, both `fn desktop` and `fusion desktop` resolve the packaged desktop runtime from the installed `@runfusion/fusion` package; they do not build `@fusion/desktop`, inspect a source workspace, or validate `package.json` files from the current directory or its ancestors.

Use `--dev` only from a Fusion source checkout after building the desktop entrypoint. It points Electron at the checkout's `packages/desktop/dist/main.js` and Vite dev server.

```bash
fn desktop
fusion desktop --no-auth
fn desktop --dev
fn desktop --paused
fn desktop --interactive
```

| Option | Description |
|---|---|
| `--dev` | Launch from a source checkout with hot-reload (connects to Vite dev server). |
| `--paused` | Launch with the AI engine paused (automation disabled). |
| `--interactive` | Interactive port selection. |
| `--no-auth` | Disable bearer-token auth for the embedded local dashboard server. This matches `fn dashboard --no-auth` for local desktop compatibility and does not change runtime asset resolution. |

`fn desktop` does not support `--no-engine`. Unlike `fn dashboard`, which can run in dashboard/API-only mode, desktop always starts the local AI engine; use `--paused` when you want the engine process running without automation doing work.

---

## `fn task`

Task lifecycle and task operations.

### Creation and planning

```bash
fn task create "Fix login race condition"
fn task create "Fix bug" --attach screenshot.png --depends FN-010
fn task create "Investigate flaky runner" --node edge-runner
fn task plan "Design a new authentication flow"
```

For AI-guided task specification, see [Planning mode](#planning-mode).

### Planning mode

Use planning mode to turn a rough idea into a triage task through an interactive AI-guided Q&A flow.

When supported by your configured runtime/model provider, planning sessions can also use builtin `WebSearch` and `WebFetch` tools for live context gathering.

Planning sessions also have read-only board tools: `fn_task_list` (list active backlog tasks) and `fn_task_show` (read full task details, including PROMPT.md) so interviews can avoid duplicate in-flight plans and anchor questions to existing work. `fn_task_list` output is bounded and falls back to a defensive formatter if the runtime task-list clamp helper is unavailable, so board reads return text instead of failing during ambient planning or heartbeat checks. `fn_task_list` also accepts `includeDeleted: true` to surface soft-deleted blockers when diagnosing stalled dependency chains, and `fn_task_show` now auto-falls back to include soft-deleted tasks with a `[SOFT-DELETED at ...]` marker.

```bash
fn task plan [description]
```

`description` is optional. If you omit it, the CLI prompts for an initial idea (`Describe your idea:`) before creating the planning session.

Planning questions are interactive and use these types:
- `text` (multi-line; finish with `DONE` on its own line)
- `single_select` (pick one option)
- `multi_select` (pick one or more comma-separated options)
- `confirm` (`[Y/n]`, Enter defaults to yes)

Planning flow:
1. Create planning session from your description/idea.
2. Answer the current question.
3. Receive either a follow-up question or completion summary.
4. Review summary (title, description, suggested size, dependencies, key deliverables).
5. Confirm creation (or skip confirmation with `--yes`).
6. Task is created in `triage` when confirmed.

- With `--yes`, final confirmation is skipped and the task is created immediately.
- Without `--yes`, the CLI asks `Create this task? [Y/n]:`; answering no cancels creation.

| Option | Description |
|---|---|
| `--yes` | Skip final confirmation before creating the planned task. |
| `--project <name>`, `-P <name>` | Run planning mode against a specific registered project. |

Planning session limit: maximum **1000 planning sessions per hour**.

### Query and logs

```bash
fn task list
fn task show FN-001
fn task logs FN-001 --follow --limit 50 --type tool
```

`fn task logs` now exposes full agent-log content for each entry type. In particular, `thinking`, `tool_result`, and `tool_error` entries preserve full multiline output (including stderr/stack details) so you can inspect raw tool responses directly from the CLI stream.

`fn task show <id>` includes routing and provenance context when available:
- task node override
- project default node fallback
- unavailable-node policy value
- source provenance line (`Source: <origin>`), including parent task / GitHub issue URL context when present

Every `fn task` subcommand that touches the board retries transient storage
failures (FN-7731, generalized to all subcommands in FN-7734): if PostgreSQL
reports a retryable transaction or availability error, the command retries
with bounded exponential backoff instead of failing
outright. If the lock hasn't cleared once the retry deadline (default 15s)
is reached, the command fails fast with a clear, actionable, non-zero-exit
error naming the task and operation rather than hanging. Override the
deadline with `FUSION_CLI_LOCK_RETRY_MS` (milliseconds). The resolved
`TaskStore` is always closed on exit (success, not-found, or lock-exhaustion)
so the CLI process exits promptly, for both a registered/cached project
store and the uncached CWD-fallback resolution branch.

Multi-step commands (`fn task create`, `fn task retry`, `fn task delete`,
`fn task merge`, the GitHub/GitLab bulk-import commands) retry each discrete
board write independently rather than retrying the whole flow, so a lock
error on a later step never redoes an already-committed earlier write (e.g.
double-creating a task). Long-lived/interactive commands (`fn task plan`,
interactive GitHub import, `fn task logs --follow`) keep their interactive
prompt loop or tail session un-retried by design but still close the
resolved store on every exit path, including on `Ctrl+C`.

The same retry-on-lock and deterministic-teardown behavior extends to
`fn branch-group *` (`list`/`show`/`abandon`/`promote`) and `fn pr *`
(`create`/`list`/`show`/`approve`/`respond`/`retry`/`merge`/`close`/
`automerge`/`automerge-cleanup`) (FN-7738). Discrete board reads/writes
retry through a momentary `database is locked` (subject to the same
`FUSION_CLI_LOCK_RETRY_MS` deadline override); external GitHub API calls and
workflow-release side effects are not retried, to avoid re-issuing an
already-completed side effect. The resolved `TaskStore` — whether resolved
from the registered/default project or the uncached CWD-fallback project —
is always closed on exit so the CLI process exits promptly.

FN-7739 extends the same pattern to `fn backup *` (`create`/`list`/
`restore`/`cleanup`), `fn memory-backup *` (`create`/`list`/`restore`),
`fn mcp *` (`list`/`add`/`edit`/`remove`/`enable`/`disable`/`import`/
`export`/`validate`), and `fn db vacuum`. `fn backup`/`fn memory-backup`
retry their `getSettings()` board read; `fn mcp` retries project-scope
`updateSettings` writes (mutations) and reads, and closes BOTH the cached
project `TaskStore` and the ad-hoc uncached secrets `TaskStore` opened by
`--secret-ref`/`--create-secret-*` resolution when no project is in scope;
`fn db vacuum` retries the VACUUM call itself (VACUUM requires an exclusive
lock, the canonical transient-lock case) and closes the resolved store
BEFORE each `process.exit()` call, since `runDbVacuum` always exits
explicitly and a pending `finally` does not run after `process.exit()`. MCP
global-scope settings live in the file-backed `GlobalSettingsStore`
(`~/.fusion/settings.json`, no database handle) and are intentionally left
with no close and no lock-retry. All of the above honor the same
`FUSION_CLI_LOCK_RETRY_MS` deadline override.

The same class of fix (FN-7740) also covers `fn research *`
(`create`/`list`/`show`/`export`/`cancel`/`retry`), `fn settings import`,
`fn agent export`, `fn git *` (`status`/`fetch`/`pull`/`push`), and
`fn project *` (`list`/`add`/`remove`/`show`/`set-default`/`detect`):

- `fn git *` and `fn agent export` never write the board, so they are
  **teardown-only** — the resolved project path is now obtained via the
  path-only helper (no cached, never-closed `TaskStore` left behind), and
  `fn agent export` additionally closes the `AgentStore` it opens on every
  exit path (success and the no-agents-to-export guard).
- `fn project list`/`show` compute per-project task counts against an
  uncached `TaskStore` per registered project; that store is now closed
  after every call (so `fn project list` no longer leaks one store per
  registered project), and the count read retries a momentary
  `database is locked` instead of silently reporting zero tasks.
- `fn settings import`'s `importSettings` write and `fn research create`
  (settings read) / `fn research export`'s `createExport` write retry
  through a momentary `database is locked` — subject to the same
  `FUSION_CLI_LOCK_RETRY_MS` deadline override as `fn task`/`fn branch-group`/
  `fn pr` — and the resolved store is closed BEFORE every `process.exit()`
  call (a pending `finally` does not run after `process.exit()`).
- `fn research create` without `--wait-for-completion` is the ONE
  intentionally-long-lived exception in the CLI: the research run continues
  in the background against the same store after the command returns, so
  that store is deliberately NOT closed on this path (closing it would
  truncate the in-flight run). Every other `fn research *` path, including
  `--wait-for-completion`, closes its store on exit.

### Execution and status

```bash
fn task move FN-001 in-progress
fn task update FN-001 2 done
fn task log FN-001 "Updated API contract"
fn task retry FN-001
fn task pause FN-001
fn task unpause FN-001
```

### Node routing controls

```bash
fn task set-node FN-001 edge-runner
fn task clear-node FN-001
```

Notes:
- `set-node` resolves either node name or node ID.
- `set-node` and `clear-node` are blocked while the task is in progress.
- Use `fn node list` / `fn node show <name>` to discover node IDs and status.

### Collaboration and guidance

```bash
fn task comment FN-001 "Needs stricter validation"
fn task comment FN-001 "Reviewed with QA" --author "alex"
fn task comments FN-001
fn task steer FN-001 "Reuse existing auth middleware"
```

### Completion, maintenance, and history

```bash
fn task attach FN-001 ./trace.log
fn task merge FN-001
fn task duplicate FN-001
fn task refine FN-001 --feedback "Add rollback handling"
fn task archive FN-001
fn task unarchive FN-001
fn task delete FN-001 --force
```

Notes:
- `fn task archive` accepts any live-board task (`triage`, `todo`, `in-progress`, `in-review`, or `done`) and preserves the original column for restore.
- `fn task unarchive` restores to the saved pre-archive column when available, with legacy archives falling back to `done`.

### Branch conflict handling

When executor branch allocation fails because `fusion/<task-id>` is already checked out, Fusion marks the task failed/investigable and logs conflict details (existing worktree path, tip SHA, stranded commits). Operators should inspect and resolve conflicting local branches/worktrees with standard git tooling, then retry the task.

### GitHub integration

Create a pull request for a task with `fn pr create <task-id>`.

Alias: `fn task pr-create <task-id>`

Maintenance: `fn pr automerge-cleanup` performs a dry run of legacy auto-merge stamps left by older `in-review` task behavior and prints affected task IDs/columns. Add `--apply` to clear those stamps after reviewing the list, and `--json` for machine-readable output.

Flags:
- `--title <title>`: Set the PR title.
- `--base <branch>`: Target base branch (default from repo/CLI settings).
- `--body <body>`: Set the PR body.
- `--draft`: Create the PR as a draft.
- `--no-ai`: Disable AI-generated PR title/body fallback.
- `--reviewer <login>`: Request a reviewer by GitHub login (repeatable for multiple reviewers).

Default behavior: PR title/body are AI-generated unless both `--title` and `--body` are provided. Use `--no-ai` to suppress AI generation.

`fn task import` creates Fusion tasks from GitHub issues. If project or global GitHub tracking defaults are enabled, imported issue tasks are marked as tracked and the tracking hook links the source issue itself instead of opening a duplicate Fusion tracking issue.

`fn task import-gitlab` creates Fusion tasks from GitLab project issues, group issues, or project merge requests using the configured GitLab instance/API URL and access token (`read_api` or `api` scope for import; `api` for later comments/close actions). It uses the GitLab HTTP API only (no `glab` dependency), supports GitLab.com and self-managed instances, stores `gitlab_import` provenance plus `gitlabTracking` task metadata for dashboard badges/details, and skips duplicates by source URL/provenance. Imported GitLab tasks can post lifecycle comments and close/reopen source or tracking targets when project settings enable those side effects; group issues require backing project identity, and Fusion never merges GitLab merge requests.

```bash
fn pr create FN-001
fn pr create FN-001 --draft --reviewer octocat --reviewer hubot --base main
fn task pr-create FN-001 --title "Fix login race" --body "Prevents duplicate session refresh." --base main
fn pr automerge-cleanup --json
fn pr automerge-cleanup --apply
fn task import owner/repo --labels bug --limit 10
fn task import owner/repo --interactive
fn task import-gitlab group/project --resource project-issues --labels bug --limit 10
fn task import-gitlab group/subgroup --resource group-issues --limit 20
fn task import-gitlab 12345 --resource merge-requests --limit 5
fn task import-gitlab platform/team/app --resource project-issues --project self-managed
```

---

## `fn project`

Manage registered projects in multi-project mode.

```bash
fn project list --json
fn project add my-app /path/to/app --isolation child-process
fn project show my-app
fn project info my-app
fn project set-default my-app
fn project detect
fn project remove my-app --force
```

Subcommands: `list|ls`, `add`, `remove|rm`, `show`, `info`, `set-default|default`, `detect`.

`fn project list` and `fn project show/info` report `In-Flight Agents` from live task state: in-progress executors plus triage planners whose task is in `triage` with `status === "planning"` and is not paused. The readout intentionally ignores stale persisted `projectHealth.inFlightAgentCount` bookkeeping.

`fn project add` registers an existing directory with Fusion. If the directory
does not contain a Git repository yet, Fusion runs a minimal `git init` during
registration and fails the registration if Git is unavailable.

---

## `fn node`

Manage external execution nodes.

```bash
fn node list --json
fn node connect edge-runner --url https://node.example.com --api-key $NODE_API_KEY --max-concurrent 4
fn node disconnect edge-runner --force
fn node show edge-runner
fn node health edge-runner
```

Subcommands: `list|ls`, `connect`, `disconnect`, `show|info`, `health`.

---

## `fn mesh`

Mesh network status.

```bash
fn mesh status [--json]
```

Subcommands: `status`.

---

## `fn mission`

Mission hierarchy operations.

```bash
fn mission create "Platform hardening" "Security and reliability initiative" --base-branch develop --goal G-001 --goal G-002
fn mission list
fn mission show mission_123
fn mission goals mission_123
fn mission link-goal mission_123 G-001
fn mission unlink-goal mission_123 G-001
fn mission delete mission_123 --force
fn mission activate-slice slice_456
```

Subcommands: `create`, `list|ls`, `show|info`, `goals`, `link-goal`, `unlink-goal`, `delete`, `activate-slice`.

`fn mission create` supports `--base-branch <branch>` to set a mission-level default integration branch used by mission feature/slice triage when no explicit branch override is provided. It also supports repeatable `--goal <goal-id>` flags to link active goals during creation.

Mission ↔ goal linkage commands operate on the persisted `mission_goals` relation:

- `fn mission goals <mission-id>` lists the linked goals for a mission.
- `fn mission link-goal <mission-id> <goal-id>` idempotently adds a goal link; archived goals reject with `GOAL_ARCHIVED` and missing goals still fail with `404`/not found.
- `fn mission unlink-goal <mission-id> <goal-id>` idempotently removes a goal link, including archived goals.

---

## `fn goals`

Goal management operations, including Slice 2 citation-audit queries.

```bash
fn goals list [--status active|archived|all]
fn goals create "Improve reliability" "Reduce flaky tests and retries"
fn goals archive G-001
fn goals citations [--goal <id>] [--agent <id>] [--surface <agent_log|task_document>] [--since <iso>] [--until <iso>] [--limit <n>] [--json]
```

Subcommands: `list|ls`, `create`, `archive`, `citations`.

Notes:
- `fn goals list` defaults to `active` goals.
- Active goals have a hard cap of 5. Create operations fail cleanly once the cap is reached.
- `fn goals citations` lists recorded goal-ID citations across `agent_log` and `task_document` and supports machine-readable output with `--json`.

---

## `fn agent`

Agent runtime operations.

```bash
fn agent stop AGENT-001
fn agent start AGENT-001
fn agent mailbox AGENT-001
fn agent import <source> [--dry-run] [--skip-existing]
fn agent export ./output-dir --company-name "My Company" --company-slug my-company
```

Subcommands: `stop`, `start`, `mailbox`, `import`, `export`.

### `fn agent stop`

Pause a running/active agent by transitioning its state to `paused`.

**Options:**
| Option | Description |
|---|---|
| `--project <name>`, `-P <name>` | Target a specific registered project before resolving the agent. |

**Behavior notes:**
- Usage: `fn agent stop <id>`.
- If the agent does not exist, the command exits with `Agent <id> not found`.
- If the agent is already paused, this is a no-op and prints `Agent <id> is already paused`.
- Invalid state transitions are rejected with `Cannot stop agent <id> — current state '<state>' cannot transition to 'paused'`.
- On success, prints `✓ Agent <id> stopped`.
- The command always closes its store connections and exits promptly on every path (success, already-paused, not-found, invalid-transition) — it never hangs. The underlying state-store write is bounded by a fast-fail deadline (default 10s, override via `FUSION_AGENT_CMD_TIMEOUT_MS`); if it cannot complete in time, the command prints a clear error naming the agent and operation and exits non-zero instead of hanging. Safe to drive from an automated recovery watcher.

**Examples:**
```bash
fn agent stop AGENT-001
fn agent stop AGENT-001 --project my-project
FUSION_AGENT_CMD_TIMEOUT_MS=5000 fn agent stop AGENT-001  # tighter fast-fail deadline
```

### `fn agent start`

Resume a paused agent by transitioning its state to `active`.

**Options:**
| Option | Description |
|---|---|
| `--project <name>`, `-P <name>` | Target a specific registered project before resolving the agent. |

**Behavior notes:**
- Usage: `fn agent start <id>`.
- If the agent does not exist, the command exits with `Agent <id> not found`.
- If the agent is already `active` or `running`, this is a no-op and prints `Agent <id> is already running (<state>)`.
- Invalid state transitions are rejected with `Cannot start agent <id> — current state '<state>' cannot transition to 'active'`.
- On success, prints `✓ Agent <id> started`.
- Same deterministic-exit and fast-fail-timeout behavior as `fn agent stop` (see above) — the command always closes its store connections and exits promptly, and the state-store write is bounded by `FUSION_AGENT_CMD_TIMEOUT_MS` (default 10s).

**Examples:**
```bash
fn agent start AGENT-001
fn agent start AGENT-001 --project my-project
```

### `fn agent mailbox`

Inspect an agent-owned inbox (different from `fn message inbox`, which shows the CLI user's inbox).

**Options:**
| Option | Description |
|---|---|
| `--project <name>`, `-P <name>` | Target a specific registered project before reading mailbox data. |

**Behavior notes:**
- Usage: `fn agent mailbox <id>`.
- Header format: `🤖 Agent Mailbox: <id> (<unreadCount> unread)`.
- Displays up to 20 most recent inbox messages for the agent.
- Unread messages are prefixed with `●`; read messages are unprefixed.
- Message previews are truncated to 80 characters with a trailing ellipsis (`…`).
- If no messages are present, prints `No messages`.

**Examples:**
```bash
fn agent mailbox AGENT-001
fn agent mailbox AGENT-001 --project my-project
```

### `fn agent export`

Export Fusion agents to an Agent Companies package directory.

**Options:**
| Option | Description |
|---|---|
| `--company-name <name>` | Override the exported company display name. |
| `--company-slug <slug>` | Override the exported company slug used in package metadata/paths. |
| `--project <name>`, `-P <name>` | Target a specific registered project before collecting agents. |

**Behavior notes:**
- Usage: `fn agent export <dir> [--company-name <name>] [--company-slug <slug>]`.
- If no agents exist in the selected project, the command exits with `No agents found to export`.
- Exported `AGENTS.md` manifests include inline `memory` for each agent so memory round-trips across package export/import.
- Successful runs print a summary including output directory, agents exported, skills exported, files written, and per-agent errors (if any).
- Output directory paths are resolved to absolute paths before export.

**Examples:**
```bash
fn agent export ./output-dir
fn agent export ./output-dir --company-name "My Company" --company-slug my-company
fn agent export ./output-dir --project my-project
```

### `fn agent import`

Import agents from [companies.sh](https://companies.sh) packages. Supports single manifest files, team packages, and archives.

**Source formats:**
- Single `AGENTS.md` manifest file
- Companies.sh package directory with `COMPANY.md`, `TEAM.md`, and `AGENTS.md`
- Archive files (`.tar.gz`, `.tgz`, `.zip`)

**Options:**
| Option | Description |
|---|---|
| `--dry-run` | Preview import without creating agents or skill files |
| `--skip-existing` | Skip agents with names that already exist in Fusion |

**Team hierarchy:**
When importing a companies.sh package with team structure, the importer preserves manager/report relationships for both fresh and partial imports. Manifest-style manager references such as `ceo`, `../ceo/AGENTS.md`, and already-valid Fusion agent IDs are resolved to actual Fusion `reportsTo` agent IDs before agents are created, and `--skip-existing` reuses matching existing managers when available instead of flattening the org tree.

**Memory import/export parity:**
Manifest-provided inline `memory` is preserved during `fn agent import` (including `--dry-run` previews) and restored onto created agents, matching export behavior so operator-authored memory is not dropped.

**Skill imports:**
When importing from a package directory or archive, the importer also imports any package skill manifests (`skills/*/SKILL.md`). Skills are written to `{project}/skills/imported/{company-slug}/{skill-slug}/SKILL.md`. Existing skill files at the target path are skipped (not overwritten). Single `AGENTS.md` file imports do not include package skills.

The import summary reports:
- Skills imported (new skills written)
- Skills skipped (already exist at target path)
- Skill errors (invalid manifests or write failures)

**Examples:**
```bash
# Import a single agent manifest
fn agent import ./ceo/AGENTS.md

# Import a full companies.sh package (includes agents and skills)
fn agent import ./my-company/

# Import from archive
fn agent import ./package.tar.gz

# Preview without creating
fn agent import ./package/ --dry-run

# Skip existing agents
fn agent import ./package/ --skip-existing
```

---

## `fn message`

User mailbox operations for sending and managing direct messages with agents.

```bash
fn message inbox
fn message inbox --user dashboard
fn message outbox
fn message send AGENT-001 "Please prioritize FN-222"
fn message read MSG-123
fn message delete MSG-123
```

| Subcommand | Description |
|---|---|
| `fn message inbox [--user <cli\|dashboard>]` | List the selected user mailbox (newest first, up to 20); defaults to the CLI mailbox. |
| `fn message outbox` | List messages you sent (newest first, up to 20). |
| `fn message send <agent-id> <content>` | Send a user→agent message and print the created message ID. |
| `fn message read <id>` | Show one full message by ID and auto-mark it as read if unread. |
| `fn message delete <id>` | Permanently delete one message by ID. |

### Mailbox behavior

- `inbox` defaults to the separate CLI user mailbox (`cli`). Use `fn message inbox --user dashboard` to automate reads of the dashboard operator mailbox (`dashboard`) shown by the UI; the two identities are intentionally not unified.
- `inbox` header shows unread totals as `Inbox (<count> unread)` or `Dashboard Inbox (<count> unread)`.
- Unread inbox rows are prefixed with `●`; read rows have no dot.
- Inbox sender labels use `Agent <id>` for agent senders and raw user IDs for user senders.
- Outbox recipient labels use `Agent <id>` for agent recipients.
- Inbox/outbox previews are truncated to 80 characters with a trailing ellipsis (`…`).
- `send` success output includes `✓ Message sent: <message-id>` plus the destination agent.
- `read` prints full metadata (`Message`, `Type`, `From`, `To`, `Time`) and the complete message body.
- `read` exits with code `1` when the message ID is not found.
- `delete` removes the message immediately and prints `✓ Message <id> deleted`.

### Options

| Option | Description |
|---|---|
| `--project <name>` | Route mailbox operations to a specific registered project (resolved via project context). Supported by all `fn message` subcommands. |
| `--user <cli\|dashboard>` | Select the mailbox for `fn message inbox`; defaults to `cli`. |

### Related command

`fn agent mailbox <agent-id>` is separate from `fn message`: it inspects an **agent-owned mailbox** (agent inbox view), while `fn message ...` manages the CLI or dashboard operator user mailbox.

---

## `fn chat`

Interactive CLI conversation loop with a specific agent.

```bash
fn chat <agent-id> [message…] [--once] [--non-interactive] [--poll-ms <n>] [--reply-timeout-ms <n>] [--conversation-id <id>]
```

### Behavior

- `fn chat <agent-id>` starts an interactive mailbox-conversation REPL.
- `fn chat <agent-id> <message…>` sends one message and waits for a reply (`--once` implied).
- Messages are sent as `user-to-agent` records from CLI user `cli` with `metadata.wakeRecipient=true`, `metadata.kind="cli-chat"`, and a durable `metadata.conversationId`.
- This is MessageStore mail plus polling, not token-streaming SSE. Replies are printed only when they carry the active conversation ID or reply to a known thread message.
- Agents replying through `fn_send_message` should pass `reply_to_message_id`; replies default to the original sender only when that parent message was addressed to the replying agent.
- One-shot chat has a reply deadline independent of the polling interval. Interactive chat tracks each outbound message independently: it prints a timeout for an unanswered request, clears that request, and continues the REPL for later messages.

### Options

| Option | Description |
|---|---|
| `--once` | Send one message and exit after first reply (or timeout). |
| `--non-interactive` | Read full stdin to EOF as message body (useful for pipes/scripts). |
| `--poll-ms <n>` | Poll interval in milliseconds (default `1000`, or `FUSION_CHAT_POLL_MS`). Poll sleeps are capped at the nearest reply deadline. |
| `--reply-timeout-ms <n>` | Per-reply deadline in milliseconds (default `60000`, or `FUSION_CHAT_REPLY_TIMEOUT_MS`), independent of `--poll-ms`. |
| `--conversation-id <id>` | Override the default named mailbox conversation ID. |

### Examples

```bash
# Interactive session
fn chat agent-abc123

# One-shot message (positional message implies --once)
fn chat agent-abc123 "status update?"

# Scripted one-shot from stdin
printf "deploy report" | fn chat agent-abc123 --once --non-interactive
```

> Agent replies require a running engine for the same project (for example `fn dashboard` or `fn serve`).
>
> See [Agents: Interactive CLI Chat](./agents.md#interactive-cli-chat) for agent-oriented details.

---

## `fn settings`

Show and manage settings.

```bash
fn settings
fn settings set maxConcurrent 4
fn settings set defaultNodeId node_abc123
fn settings set unavailableNodePolicy fallback-local
fn settings set worktrunk.enabled true
fn settings export [--scope global|project|both] [--output <file>]
fn settings import <file> [--scope global|project|both] [--merge] [--yes]
```

| Option | Description |
|---|---|
| `--scope` | Scope selector for `settings export` and `settings import`: `global`, `project`, or `both` (default: `both`). |
| `--output` | Custom output file path for `settings export`. |
| `--merge` | Merge imported values with existing settings (used by `settings import`). |
| `--yes` | Skip confirmation prompt during `settings import`. |

---

## `fn mcp`

Manage Fusion MCP server definitions for stdio, SSE, and streamable HTTP transports. See [MCP](./mcp.md) for the full configuration and usage guide, including dashboard flows and secret-reference behavior.

```bash
fn mcp list [--project <name>] [--json]
fn mcp add <name> --scope global|project --transport stdio --command <cmd> [--arg <arg> ...]
fn mcp add <name> --scope global|project --transport sse|http --url <url>
fn mcp edit <name> [--scope global|project] [--transport stdio|sse|http] [--command <cmd>|--url <url>]
fn mcp remove <name> [--scope global|project]
fn mcp enable <name> [--scope global|project]
fn mcp disable <name> [--scope global|project]
fn mcp import <claude-desktop.json> [--scope global|project] [--yes]
fn mcp export [--scope global|project|effective] [--output <file>] [--json]
fn mcp validate [--scope global|project|effective] [--json]
```

Scope semantics:
- `--scope global` writes shared MCP declarations in global settings.
- `--scope project` writes the selected project's declarations. Project servers override same-named global servers; a project server with `enabled:false` disables the inherited global server without deleting it.
- `list`, `export`, and `validate` can show the `effective` resolution, which is global plus project overrides after disabled entries are removed.

Secret handling:
- Fusion never persists raw MCP env/header/token-like values in settings. Sensitive fields are stored only as Fusion secret references (`{ secretRef, scope }`).
- Use `--env KEY=SECRET_REF` or `--header NAME=SECRET_REF` to attach existing secrets. Add `--secret-scope global|project` when the referenced secret lives outside the command's default scope.
- Use `--create-secret-env KEY=VALUE` or `--create-secret-header NAME=VALUE` when you want the CLI to create a Fusion secret and persist only the resulting reference.
- `--env-raw` and `--header-raw` are rejected by design; they exist only to produce an explicit no-plaintext error for scripts that try to pass inline sensitive values.
- `fn mcp import` accepts Claude Desktop-style `{ "mcpServers": { ... } }` JSON, creates Fusion secrets for imported plaintext env/header values, and writes only secret references.
- `list`, `export`, and `validate` print descriptors/summaries, never decrypted secret values.

| Option | Description |
|---|---|
| `--scope` | `global` or `project` for writes; `global`, `project`, or `effective` for read/export/validate commands. |
| `--transport` | Server transport for add/edit: `stdio`, `sse`, `http`, or `streamable-http`. |
| `--command` | Command path/name for `stdio` servers. |
| `--arg <arg>` / `--args <args>` | Arguments for `stdio` servers. Repeat `--arg`; `--args` accepts a space-separated string. |
| `--url` | URL for `sse`, `http`, or `streamable-http` servers. |
| `--env KEY=SECRET_REF` | Attach an env var to an existing secret reference. |
| `--header NAME=SECRET_REF` | Attach an HTTP/SSE header to an existing secret reference. |
| `--secret-scope` | Scope used when resolving `--env`, `--header`, or `--secret-ref` (default: command scope). |
| `--secret-ref` | Existing secret reference for token-like single-secret flows. |
| `--create-secret-env KEY=VALUE` | Create a Fusion secret for an env var and store only the reference. |
| `--create-secret-header NAME=VALUE` | Create a Fusion secret for a header and store only the reference. |
| `--output <file>` | Write `fn mcp export` output to a file instead of stdout. |
| `--json` | Print machine-readable output for list/export/validate where supported. |
| `--yes` | Skip confirmation during import. |

---

## `fn provider`

Manage custom AI providers from the CLI — the setup path for CCC PRD understanding and authoring on a headless node.

```bash
fn provider list [--json]
fn provider add --name <name> --base-url <url> [--api-type <type>] [--model <id>[:<name>]]... [--max-tokens <n>] [--context-window <n>] [--api-key-stdin] [--allow-remote]
fn provider remove <registry-key|id> [--yes]
```

`fn provider add` echoes the derived registry key to pass as `--provider`. It is loopback-only by default: a base URL outside `http://127.0.0.1:<port>/<path>` is refused unless `--allow-remote` is given, and CCC PRD authoring/understanding will still refuse a remote provider. API keys are read from stdin only (`--api-key-stdin`) — an inline value would leak into shell history — and many local backends also require a placeholder key so credential resolution succeeds at prompt time.

`--max-tokens` and `--context-window` declare the backend's real generation and window limits on every `--model` entry of the registration. When absent, the registry assumes 16384 response tokens and a 128000-token window; declare the real values when long structured responses truncate with finish reason "length", or when the backend's window is smaller than the default. A model id containing a literal colon is written `\:` (the unescaped colon separates the optional display name).

`fn provider remove` refuses without `--yes` and identifies the provider by registry key or id. Re-adding a name that already exists creates a second entry whose registry key gets a `-2` suffix — remove the old entry first when the intent is replacement.

---

## `fn git`

Project git operations.

```bash
fn git status
fn git fetch
fn git fetch upstream
fn git pull --yes
fn git push --yes
```

---

## `fn backup`

Database backup lifecycle.

```bash
fn backup --create
fn backup --list
fn backup --restore .fusion/backups/fusion-2026-04-08.db
fn backup --cleanup
```

---

## `fn plugin`

Plugin lifecycle management.

```bash
fn plugin list
fn plugin install <path> [--ai-scan]
fn plugin rescan <id>
fn plugin trust <id>
fn plugin untrust <id>
fn plugin verify <id>
fn plugin uninstall <id> --force
fn plugin enable <id>
fn plugin disable <id>
fn plugin create <name>
fn plugin new <name> [--output <dir>] [--scope <scope>]
fn plugin dev <path> [--once] [--ai-scan]
fn plugin publish <path> [--dry-run] [--previous-version <semver>]
```

Subcommands: `list|ls`, `install`, `rescan`, `trust`, `untrust`, `verify`, `uninstall`, `enable`, `disable`, `create`, `new`, `dev`, `publish`.

Scope semantics:
- `fn plugin install <path>` accepts a built plugin directory or installed package name, not a packed `.tgz` tarball; extract tarballs before installing.
- `fn plugin install` / `fn plugin uninstall` are **global** operations
- `fn plugin enable` / `fn plugin disable` are **project-scoped** operations (`--project` selects the project context)
- `fn plugin list` shows globally installed plugins plus enabled/disabled state for the current project context

`fn plugin install --ai-scan` enables AI security scanning on plugin load. `fn plugin rescan <id>` runs a fresh scan/reload cycle and prints plugin name, verdict, summary, and finding count. It exits non-zero for `blocked`, `error`, or `unavailable` verdicts.

`fn plugin publish --dry-run <path>` runs an offline, non-mutating publish preflight for external authors. It validates `manifest.json`, the compiled JavaScript entrypoint, declared lifecycle hooks, and the optional version bump (`--previous-version <semver>`), then prints manual `pnpm build` → `pnpm pack` → `npm publish --access public` next steps without installing, uploading, or tagging anything.

---

## `fn skills`

Browse and install agent skills from [skills.sh](https://skills.sh).

```bash
fn skills search <query> [--limit <n>]
fn skills install <owner/repo> [--skill <name>]
```

Subcommands: `search`, `install`.

| Option | Description |
|---|---|
| `--limit` | Max search results (default: 10, max: 50). Used by `search`. |
| `--skill` | Install a specific skill by name. Used by `install`. |

---

## PRD campaign (`fn prd`)

Author, validate, compile, import, and operate a CCC PRD campaign: a manifest-scoped set of admitted source files that is frozen into a deterministic, hash-addressed workflow bundle, landed on the task board, and then driven to completion under explicit operator confirmation.

The subcommands split into two halves with very different blast radius:

- **Packet subcommands** — `template`, `lint`, `corpus`, `discover`, `freeze`, `author`, `validate`, `compile`, `policy`, `understand`. These read and write files on disk only. They never touch the task board and never need a database.
- **Operator subcommands** — `preview`, `import`, `inspect`, `reconcile`, `status`, `approve-execution`, `approve-merge`, `pause`, `resume`, `stop`, `resolve-proof`, `resolve-provider`. These resolve a project and require a PostgreSQL async data layer; without one they refuse with `CCC_PRD_POSTGRES_UNAVAILABLE`. `import`, the approvals, and the lifecycle controls mutate durable campaign state.

Every state-changing operator subcommand requires an exact `--confirm <digest>` echoed back from a fresh `preview`, `status`, or resolution-preview read. The digest covers the identity of what you looked at, so a plan that drifted underneath you produces a mismatch refusal instead of an unintended write.

```bash
fn prd template
fn prd lint <prd-path>
fn prd corpus <active-projects-root>
fn prd discover <active-projects-root>
fn prd freeze <active-projects-root> <selected-prd-path> <output-dir> [context flags | --context-stdin]

fn prd author <root-dir> <manifest-path> <sidecar-output> \
  --target <repository> --base <40-hex-commit> \
  --provider <provider> --model <model> \
  --max-requests <n> --max-duration-ms <n> --max-concurrency <n> \
  --max-prompt-bytes <n> --max-response-bytes <n> --max-review-items <n>

fn prd author <root-dir> <manifest-path> <proposal-path> <sidecar-output>

fn prd understand <root-dir> <manifest-path> <review-output> --provider <provider> --model <model> \
  --max-duration-ms <n> --max-prompt-bytes <n> --max-response-bytes <n> --max-review-items <n>

fn prd validate <root-dir> <manifest-path> <sidecar-path> <expected-target> <expected-base>
fn prd compile <root-dir> <manifest-path> <sidecar-path> <expected-target> <expected-base>

fn prd policy <root-dir> <manifest-path> <sidecar-path> <expected-target> <expected-base> <output-path> \
  --provider <provider> --model <model> --transport <pi|cli> [--cli-adapter <id>]
fn prd policy <root-dir> <manifest-path> <sidecar-path> <expected-target> <expected-base> <output-path> \
  --routes-file <path>

fn prd new-key
fn prd preview <root-dir> <manifest-path> <sidecar-path> <execution-plan-path> <expected-target> <expected-base>
fn prd import <root-dir> <manifest-path> <sidecar-path> <execution-plan-path> <expected-target> <expected-base> \
  <idempotency-key> --confirm <preview-digest>

fn prd inspect <idempotency-key>
fn prd reconcile <idempotency-key>
fn prd status <idempotency-key>
fn prd approve-execution <idempotency-key> <approval-request-id> --confirm <approval-digest>
fn prd approve-merge <idempotency-key> <approval-request-id> --confirm <approval-digest>
fn prd pause <idempotency-key> --confirm <status-digest>
fn prd resume <idempotency-key> --confirm <status-digest>
fn prd stop <idempotency-key> --reason <reason> --confirm <status-digest>
fn prd resolve-proof <idempotency-key> <attempt-key> <evidence-path> [--confirm <resolution-digest>]
fn prd resolve-provider <idempotency-key> <attempt-key> <committed|proved-failed> <observer-id> <evidence-sha256> \
  [--confirm <resolution-digest>]
```

Every operator subcommand also accepts `[--project <id|name>]` to pick the project context, and `--json` to force machine-readable JSON output.

### Packet intake helpers

`fn prd template` prints the PRD intake contract template (schema version plus the Markdown skeleton) so an author starts from the shape the compiler expects. `fn prd lint <prd-path>` checks one PRD document against that contract and reports diagnostics without writing anything.

`fn prd corpus <active-projects-root>` builds a manifest of the PRD corpus under a projects root; `fn prd discover <active-projects-root>` reports which documents in that root look like campaign candidates. Both are read-only.

`fn prd freeze <active-projects-root> <selected-prd-path> <output-dir>` copies one selected PRD into a frozen packet directory — the manifest plus admitted sources the rest of the pipeline consumes. Typed operator context can be supplied either as guided flags (`--target`, `--base`, `--owned-path`, `--write-root`, `--write-purpose`, and the `--max-*` bounds) or as one bounded JSON object on stdin with `--context-stdin`.

### `fn prd understand`

```bash
fn prd understand <root-dir> <manifest-path> <review-output> --provider <provider> --model <model> --max-duration-ms <n> --max-prompt-bytes <n> --max-response-bytes <n> --max-review-items <n>
```

Runs a bounded, review-only pass over an admitted manifest and writes a generated understanding report to `<review-output>`. It produces no sidecar and no bundle, so it cannot advance a packet toward import — use it to check whether the manifest says what you think it says before authoring.

### `fn prd author` — native bounded form

```bash
fn prd author <root-dir> <manifest-path> <sidecar-output> --target <repository> --base <40-hex-commit> --provider <provider> --model <model> --max-requests <n> --max-duration-ms <n> --max-concurrency <n> --max-prompt-bytes <n> --max-response-bytes <n> --max-review-items <n>
```

Calls a live provider/model through the native authoring adapter to generate a **candidate sidecar** — a traceable, versioned draft of the campaign (target repository, admitted manifest entries, workflow IR, review payload) written atomically to `<sidecar-output>`. The bounded flags are all required and enforced together:

| Option | Description |
|---|---|
| `--target <repository>` | Repository path the candidate campaign targets. |
| `--base <40-hex-commit>` | Exact 40-character hex commit the campaign is based on. |
| `--provider <provider>` / `--model <model>` | Live provider and model identifiers for the native authoring adapter. |
| `--max-requests <n>` | Maximum provider requests the authoring run may issue. |
| `--max-duration-ms <n>` | Wall-clock ceiling for the authoring run. |
| `--max-concurrency <n>` | Maximum concurrent provider requests. |
| `--max-prompt-bytes <n>` / `--max-response-bytes <n>` | Per-request prompt/response byte ceilings. |
| `--max-review-items <n>` | Maximum number of items the bounded review payload may carry (zero is allowed). |

The candidate's `review` payload reports bounded **ambiguity**, **exception**, and **protected-decision** items the authoring run flagged for a human to resolve before the packet is trusted — `fn prd author` itself never resolves them. Re-running `author` against an existing sidecar output passes it back in as `previousSidecar` so incremental authoring runs can build on prior review state; the target must still be an admitted, non-protected path inside `<root-dir>`.

### `fn prd author` — deterministic proposal-file form (compatibility)

```bash
fn prd author <root-dir> <manifest-path> <proposal-path> <sidecar-output>
```

Same sidecar schema and output shape as the native form — and the same downstream `fn prd validate`/`fn prd compile` enforcement once a sidecar exists — but with zero live-provider calls: `<proposal-path>` is a pre-built JSON file already shaped like the authoring adapter's candidate output, and the CLI reads it in directly instead of dispatching a provider request. This is the deterministic path used by fixtures, canaries, and any workflow that needs a reproducible sidecar without a live model in the loop.

This compatibility form does **not** get the native form's authoring-time constraint enforcement: it passes no target repository, no execution bounds, no `--max-review-items` ceiling, and no previous sidecar into authoring, so the target/bounds drift checks, the review-item ceiling check, and the previous-sidecar identity-drift check are all skipped at authoring time. A malformed or out-of-bounds proposal file is only caught later, by `fn prd validate`/`fn prd compile` against `<expected-target>`/`<expected-base>` and full sidecar structural validation — not by `fn prd author` itself on this route.

### `fn prd validate`

```bash
fn prd validate <root-dir> <manifest-path> <sidecar-path> <expected-target> <expected-base>
```

Runs the same admission and structural checks as `compile`, but only reports diagnostics — it never emits a bundle and never touches the board. Prints `{ "kind": "diagnostics", "valid": <bool>, "diagnostics": [...] }`. Use it to fail fast in scripts before attempting a real `compile`.

### `fn prd compile`

```bash
fn prd compile <root-dir> <manifest-path> <sidecar-path> <expected-target> <expected-base>
```

Re-derives and checks the sidecar against the manifest and expected target/base, then emits the deterministic semantic bundle (`{ "kind": "bundle", ... }`) that downstream import consumes. `compile` is pure with respect to the task board: it reads the manifest and sidecar from disk and writes nothing back to either.

### `fn prd policy`

```bash
fn prd policy <root-dir> <manifest-path> <sidecar-path> <expected-target> <expected-base> <output-path> --provider <provider> --model <model> --transport <pi|cli> [--cli-adapter <id>]
fn prd policy <root-dir> <manifest-path> <sidecar-path> <expected-target> <expected-base> <output-path> --routes-file <path>
```

Compiles the packet and writes the execution plan (`kind: "execution-plan"`) that `preview` and `import` later read as `<execution-plan-path>`. The two forms are mutually exclusive and exactly one is required: single-route (`--provider`/`--model`/`--transport`, with `--cli-adapter <id>` required for and only for `--transport cli`) or a multi-route file (`--routes-file`). Mixing them is a usage error.

### `fn prd new-key`

```bash
fn prd new-key
```

Prints one freshly generated idempotency key for use as the `<idempotency-key>` argument to `import` and to every later command that addresses the campaign. The key is the campaign's durable handle — record it before importing, because `inspect`, `status`, the approvals, and the lifecycle controls all require it.

### `fn prd preview`

```bash
fn prd preview <root-dir> <manifest-path> <sidecar-path> <execution-plan-path> <expected-target> <expected-base> [--project <id|name>]
```

Compiles the packet, reads the execution plan, resolves the project, and reports exactly what an import would land: ordered sources, requirements, tasks, proofs, workflows, protected actions, admitted write roots, bounds, non-goals, material coverage, verifier-confinement readiness, and a `confirmationDigest`. **`preview` writes nothing** — no campaign rows, no staging files, no approvals.

The digest is computed over the project identity, target repository, resolved target `HEAD`, packet and sidecar hashes, and the execution policy. Preview refuses rather than reporting a stale plan if the resolved project does not match the packet's target (`CCC_PRD_PROJECT_TARGET_MISMATCH`) or if the repository `HEAD` has moved off the frozen base (`CCC_PRD_TARGET_HEAD_DRIFT`).

### `fn prd import`

```bash
fn prd import <root-dir> <manifest-path> <sidecar-path> <execution-plan-path> <expected-target> <expected-base> <idempotency-key> --confirm <preview-digest> [--project <id|name>]
```

Lands the compiled bundle on the task board transactionally: campaign rows, tasks, workflow work items, and the idempotency record keyed by `<idempotency-key>`. Re-running with the same key is idempotent — it reports the existing import rather than creating a second campaign. This is the first board-mutating step in the ladder.

Import re-derives the preview from live state and compares it to `--confirm <preview-digest>`, which must be the 64-character hex `confirmationDigest` from a **fresh** `preview`. A digest that no longer matches current state is refused with `CCC_PRD_CONFIRMATION_MISMATCH` and nothing is written — the refusal is the point, not an error to work around. Import additionally refuses when verifier confinement is unavailable on the host (`CCC_CAMPAIGN_VERIFIER_CONFINEMENT_UNAVAILABLE`), because exact requirement proof could not be run safely; the frozen packet stays reviewable and untouched.

### `fn prd inspect` / `fn prd reconcile`

```bash
fn prd inspect <idempotency-key> [--project <id|name>]
fn prd reconcile <idempotency-key> [--project <id|name>]
```

`inspect` reports the durable import record for a key without changing it, and exits `1` when no import exists for that key (`found: false`). `reconcile` re-runs the importer's restart path against durable state so an interrupted import converges to a consistent record.

### `fn prd status`

```bash
fn prd status <idempotency-key> [--project <id|name>]
```

The operator's main read: campaign work items, provider and proof attempts, receipts, pending approvals, and the currently available operator controls. It also emits the fresh confirmation digests for each pending merge and live-execution approval, with their expiry times. Claim and controller tokens are redacted from the output. An unknown key reports `found: false` and exits `1`.

Every digest the control commands need comes from here, so the normal loop is: run `status`, read the digest for the exact action you intend, then run that action with `--confirm <digest>`.

### `fn prd approve-execution`

```bash
fn prd approve-execution <idempotency-key> <approval-request-id> --confirm <approval-digest> [--project <id|name>]
```

Grants one pending live-execution approval, releasing a campaign work item that is holding at `manual-required` so live coding can start. The digest must match the approval's current confirmation from `status`; a stale or mismatched digest is refused (`CCC_PRD_LIVE_EXECUTION_CONFIRMATION_REFUSED`), as is an unknown approval id. If verifier confinement is not ready on this host, the approval is left untouched and the command refuses rather than starting execution that cannot be proved.

### `fn prd approve-merge`

```bash
fn prd approve-merge <idempotency-key> <approval-request-id> --confirm <approval-digest> [--project <id|name>]
```

Grants one pending merge approval and performs the controlled Git landing for that campaign task. Same freshness rule: the digest comes from `status` and a stale one is refused (`CCC_PRD_MERGE_CONFIRMATION_REFUSED`). Approvals carry an expiry, so a digest read long before the decision may need to be re-read.

### `fn prd pause` / `fn prd resume` / `fn prd stop`

```bash
fn prd pause <idempotency-key> --confirm <status-digest> [--project <id|name>]
fn prd resume <idempotency-key> --confirm <status-digest> [--project <id|name>]
fn prd stop <idempotency-key> --reason <reason> --confirm <status-digest> [--project <id|name>]
```

Lifecycle controls over a running campaign. `pause` stops new work from being leased and `resume` lifts that hold; both take a status digest and nothing else. `stop` ends the campaign and additionally requires `--reason <reason>` — a non-empty, non-padded string recorded with the stop — so the durable record says why. `abandon` is accepted as an alias for `stop` and takes the same arguments. Stopping preserves evidence; it does not delete receipts or work items.

### `fn prd resolve-proof`

```bash
fn prd resolve-proof <idempotency-key> <attempt-key> <evidence-path> [--confirm <resolution-digest>] [--project <id|name>]
```

Resolves one proof attempt that Fusion could not settle on its own, using operator-supplied evidence read from `<evidence-path>`. `<attempt-key>` is the exact `ccc-proof-attempt-<64-hex>` key from `status`. Run it **without** `--confirm` first: that form is a preview that reports the resolution context and the digest to confirm, and changes nothing. Re-run with `--confirm <resolution-digest>` to commit the resolution.

### `fn prd resolve-provider`

```bash
fn prd resolve-provider <idempotency-key> <attempt-key> <committed|proved-failed> <observer-id> <evidence-sha256> [--confirm <resolution-digest>] [--project <id|name>]
```

Settles a provider effect that ended in `dispatched_unknown` — Fusion issued the effect but never learned the outcome. `<attempt-key>` is the exact `ccc-provider-attempt-<64-hex>` key from `status`, the outcome must be `committed` or `proved-failed`, `<observer-id>` names who observed it, and `<evidence-sha256>` is the 64-character hex digest of the evidence. As with `resolve-proof`, omitting `--confirm` previews the resolution and writes nothing; adding the returned digest commits it. Only assert `committed` when you have actually observed the effect landing — this is the operator taking responsibility for durable state Fusion could not verify.

### Exit-code contract

| Exit code | Meaning |
|---|---|
| `0` | Success — candidate authored, diagnostics report valid, bundle compiled, preview/status rendered, import landed, or a control action applied. |
| `1` | Semantic refusal — admission, provider, review-bound, or validation/compile failure reported in the JSON payload (`kind: "refusal"` for author, `valid: false` for validate, `kind: "refusal"` for compile). |
| `1` | Not found — `fn prd inspect` and `fn prd status` exit `1` with `found: false` when no campaign exists for the given idempotency key. This is a lookup miss, not a failure. |
| `1` | Operator-loop refusal — a `preview`/`import`/approval/lifecycle/resolution command declined to act. The payload is `kind: "refusal"` with `diagnostics`, plus operator-facing fields: `safeState` (what is and is not true of durable state), `decisionOwner`, `consequence`, `approvalExpiresAt`, `recoveryOptions[]`, and `nextSafeAction`. Read `nextSafeAction` before retrying — an uncertain effect should be inspected with `fn prd status`, not blindly repeated. |
| `2` | Usage error — missing/malformed arguments; prints the `fn prd` usage string instead of JSON. |

---

## Useful option flags by context

| Option | Used by |
|---|---|
| `--project`, `-P` | Most project-scoped commands (for example: `fn task ...`, `fn message ...`, `fn agent mailbox`, `fn settings`, `fn research`, `fn mission`, `fn node`, `fn plugin`, `fn skills`) |
| `--port`, `-p` | `fn dashboard`, `fn serve`, `fn daemon` |
| `--host` | `fn serve`, `fn daemon` |
| `--interactive` | `fn dashboard`, `fn serve`, `fn daemon`, `fn desktop`, `fn task import`, `fn project add` |
| `--paused` | `fn dashboard`, `fn serve`, `fn daemon`, `fn desktop` |
| `--dev` | `fn dashboard`, `fn desktop` |
| `--no-auth` | `fn dashboard`, `fn desktop`, `fn chat` |
| `--no-engine` | `fn dashboard` |
| `--attach` | `fn task create` |
| `--depends` | `fn task create` |
| `--node` | `fn task create` |
| `--feedback` | `fn task refine` |
| `--confirm` | `fn prd import`, `fn prd approve-execution`, `fn prd approve-merge`, `fn prd pause`, `fn prd resume`, `fn prd stop`, and (optionally) `fn prd resolve-proof` / `fn prd resolve-provider`. Takes the 64-character hex digest from a fresh `fn prd preview`, `fn prd status`, or resolution preview. Not skippable and not a yes/no flag — a stale digest is refused. |
| `--reason` | `fn prd stop` (and its `abandon` alias), where it is required. Records a non-empty operator reason with the stop. |
| `--json` | `fn update`, `fn pr automerge-cleanup`, `fn research *`, `fn project list`, `fn node list/show`, `fn mesh status`, `fn mcp list/validate`, `fn workflow validate`, and the `fn prd` operator subcommands, which render a human-readable summary by default and emit the raw JSON envelope with `--json`. |
| `--yes` | confirmation-skipping flows (`task plan`, `settings import`, git pull/push, etc.) |
| `--limit`, `-l` | `fn task import`, `fn task import-gitlab` (default: 30, max: 100), `fn skills search` (default: 10, max: 50) |
| `--labels`, `-L` | `fn task import`, `fn task import-gitlab` |
| `--resource`, `-r` | `fn task import-gitlab` (`project-issues`, `group-issues`, or `merge-requests`) |
| `--skill` | `fn skills install` |
| `--dry-run` | `fn agent import` |
| `--skip-existing` | `fn agent import` |
| `--company-name` | `fn agent export` |
| `--company-slug` | `fn agent export` |
| `--once` | `fn chat` |
| `--non-interactive` | `fn chat` |
| `--poll-ms` | `fn chat` |
| `--reply-timeout-ms` | `fn chat` |

For configuration details used by these commands, see [Settings Reference](./settings-reference.md).

### Organization portability

- `fn org-export <file> [--project <name>]` writes a single secret-scrubbed bundle of
  the selected project's agents, raw skill files, routines, automations, and settings
  plus global settings.
- `fn org-import <file> [--project <name>] [--dry-run] [--collision-mode skip|suffix]`
  materializes a bundle. `--dry-run` reports the plan without modifying stores or files;
  collision mode defaults to `skip` and `suffix` creates deterministically named copies.
