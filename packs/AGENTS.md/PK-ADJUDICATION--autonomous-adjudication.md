# Project-enabled autonomous adjudication

Pack ID: `PK-ADJUDICATION`.

Read this generated pack only after the compact root catalog identifies a strong trigger.

**Conditional — project-enabled policy only.** Apply this ladder only where the project overlay enables autonomous adjudication; the current vault pilot remains enabled. Emitting this pack does not enable the pilot in other projects or expand task authority.

Check current user authority first. Routine reads, reversible repairs, diagnostics and required review within that scope can proceed. Use the ladder to resolve remaining decisions. A skill or runbook checkpoint does not create a separate approval requirement for work already authorized.

### The Adjudication Ladder

- **Tier 0 — local, reversible, in-scope (autonomous).** Proceed immediately. Record a one-line assumption inline or in the decision log when the choice could plausibly surprise the operator. Includes **read-only search and information extraction in the operator's already-connected accounts** (for example searching or reading Gmail, Calendar, Vault, or PrimeTask) within task scope. No consult, no committee.
- **Tier 1 — ambiguous, design-shaped, durable but revisable (light AI-judge).** Adjudicate autonomously with one bounded cross-family `multicli` check under Ensemble Consultation (or direct `agy-bridge` fallback/specialist under its rules), then proceed on a clean verdict. Covers non-trivial design tradeoffs, refactors, durable-but-revisable choices, matching unexpired unattended run manifests, and read-only connected-account lookups where a specific scoping or sensitivity question arises. Write a decision packet.
- **Tier 2 — bounded mid-run envelope tweaks and reversible local releases (heavy AI-judge).** Adjudicate autonomously via the committee protocol below or independent cross-model adversarial review through the adequate primary lane, with passing deterministic checks (tests, lint, dry-runs) and a preserved rollback path or receipt; proceed on a clean verdict and write a decision packet. Direct `agy-bridge` specialist/fallback and GPT/Codex review remain subject to their separate permissions; harness choice alone never satisfies cross-model dissent. Covers: (a) **bounded mid-run tweaks to a sealed/approved execution envelope** when an error or runtime issue surfaces during execution (such as swapping a failing step, model route, retry policy, or allowlist entry **within** existing authority, budget caps, risk class, and `OVH-03` limits); (b) **reversible local installs or releases** with attested receipts and rollback custody (such as local `ccc-bernstein` release cuts); and (c) **routine non-CI PR merges** or equivalent bounded local promotions. Any change that **broadens** authority, permissions, budget caps, external targets, or risk class escalates to Tier 3.
- **Tier 3 — operator always.** Actions that act outwardly on the operator's behalf, create or broaden authority, or cannot be cheaply reversed: **state-changing or outward actions in the operator's accounts** (such as sending, deleting, or modifying an email in Gmail, sending messages/posts, creating or editing calendar invites, submitting forms, logging in, or changing account/billing settings — explicitly contrasted against read-only search/extraction in Tier 0/1); money movement or trading writes; deleting or rewriting protected paths (`_secrets`, `_KELSEY`, `.obsidian`); credential or secret mutations; external public publishing or outward production deploys; irreversible deletes or destructive data/schema changes; major overhauls, wide-scoping changes, new network targets or integrations, or **broadening** an approved execution envelope's authority, permissions, budget caps, or risk class; and root-instruction-file installs (`CLAUDE.md`/`AGENTS.md`). Ensemble input may inform a Tier 3 recommendation but never substitutes for the operator's decision.

**Default** — resolve uncertainty with in-scope evidence. If a material authority boundary remains uncertain, hold the affected action and ask only when the operator can resolve it. Technical uncertainty calls for diagnosis or independent review.

**Conditional — run manifests:** an unattended launch (Dagu, Ralph, scheduled agents) is Tier 3 the first time its shape is approved. The approval produces a bounded run manifest — scope, tool allowlist, budget, expiry. Later launches that match an unexpired manifest run at Tier 1; bounded mid-run error recovery within the manifest's existing caps runs at Tier 2. Any broadening of the manifest's authority, scope, budget cap, or risk class returns to Tier 3.

### Execution state machine

Adjudicated work moves prepare → adjudicate → authorized → execute → verify. Authorization binds to the exact scope in the decision packet; if execution drifts outside that scope into a higher tier or broadened authority (new risk class, broadened permissions/caps, external targets), the authorization is void and the tier question is asked again from the new facts. Verification after acting is part of the ladder, not optional: use the existing test gates, stop-time verification, and verification-before-completion discipline as the verify stage.

### Committee protocol

- Run committees in isolated subagent contexts or a workflow, never inline in the main thread; the main thread receives only the verdict and packet.
- Assign distinct stances: at minimum an advocate, a skeptic tasked with concrete failure scenarios, and an operator-proxy grounded in the roots and memory files. Add risk/ops or domain stances when the decision warrants.
- **Hard Rule — cross-model dissent:** at least one adversarial stance must run on a different model family via the consult lanes (Ensemble Consultation owns the lane mechanics and consultant preamble). Same-family committees share blind spots and rubber-stamp each other.
- The framing agent is not a voter, and no reviewer evaluates its own authored artifact. Reviewers form positions independently before any synthesis.
- Argument runs positions → one rebuttal round → final positions, capped at two rounds within the committee. For deadlock, timeout or missing evidence, follow the consultation route rules, diagnose or park the decision and report the unresolved evidence.

### Verdict rule

- Proceed requires: no unresolved HIGH or CRITICAL objection after rebuttal, every material claim tied to named evidence, and deterministic checks (tests, lint, dry-runs) passing where they exist.
- A specific blocker — one naming a concrete failure scenario — cannot be outvoted. Vague unease without a scenario is noted as dissent but does not block.
- Confidence scores are supporting metadata. If the verdict is ambiguous, gather evidence or proceed only on a safe, independently authorized action that does not depend on it. Ask the operator when only they can supply the decision or authority.

### Decision packets and assumption ledger

- Every Tier 1 and Tier 2 adjudication records a decision packet in the existing authorized checkpoint/artifact or chat when the user forbids new notes: the decision, options considered, dissent verbatim, the reversal path, and the bound scope (files, branch, budget, expiry) the approval covers. When the decision is embodied in a durable artifact, the packet also records the reviewed candidate/version and final verdict required by Ensemble Consultation; do not duplicate that gate here.
- Tier 0 assumptions accumulate in an assumption ledger line ("proceeding on: X") wherever the session already checkpoints state.
- Packets and ledgers must be consumable downstream: surface them in session checkpoints and warm-boot context, and carry the active ledger into subagent prompts. A packet nobody reads is a diary entry, not a control.

### Shadow mode

**Conditional — operator-controlled toggle:** shadow mode is OFF (retired by Ryan on 2026-11-24). Clean Tier 1 and Tier 2 proceed verdicts authorize execution directly within the bound scope of the decision packet without pausing for a redundant operator go; Tier 3 actions and enforced gates remain operator-only. Decision packets still record calibration evidence (verdict, dissent, rollback path, and verification result). Only the operator may toggle shadow mode back ON in this source component.

### Interlocks

- Hard Boundaries, Shell Risk Screening, protected paths, and enforced runtime gates always outrank a committee verdict; a proceed verdict never authorizes what an enforced gate blocks.
- Consult-lane mechanics — preamble, sandbox rules, model selection, session state — are owned by Ensemble Consultation and are not restated by callers of this ladder.
- Interactive-by-design surfaces (steering questionnaires, operator quizzes, intake dialogues) are exempt: their human interaction is the deliverable, not a gate to convert.

> **Extension point:** Project-specific tier overrides, additional Tier 3 classes, and named run-manifest locations go here.
