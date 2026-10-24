# Project-enabled autonomous adjudication

Pack ID: `PK-ADJUDICATION`.

Read this generated pack only after the compact root catalog identifies a strong trigger.

**Conditional — project-enabled policy only.** Apply this ladder only where the project overlay enables autonomous adjudication; the current vault pilot remains enabled. Emitting this pack does not enable the pilot in other projects or expand task authority.

Sort every non-trivial decision into one of three tiers before acting. Skills and workflows reference this ladder instead of carrying their own approval gates; a skill-local "ask the user" checkpoint is a Tier assignment, not a separate mechanism.

### The Adjudication Ladder

- **Tier 0 — reversible, local, in-scope.** Proceed immediately. Record a one-line assumption inline or in the decision log when the choice could plausibly surprise the operator. No consult, no committee.
- **Tier 1 — ambiguous, design-shaped, durable but revisable.** Adjudicate autonomously, then proceed on a clean verdict. Cheap form: one bounded multicli check under Ensemble Consultation. Heavy form: a committee (below) or independent cross-model adversarial review through the adequate primary lane; direct agy-bridge specialist/fallback and GPT/Codex review remain subject to their separate permissions. Harness choice never satisfies cross-model dissent by itself. Write a decision packet either way.
- **Tier 2 — operator always.** Any action that creates or expands authority, or cannot be cheaply reversed: money movement or trading writes, publishing or deploying outward, deleting or rewriting protected paths, secrets and credentials, new network targets or integrations, irreversible data or schema changes, root-instruction-file installs, and any change to an approved execution envelope (run manifests, tool allowlists, budgets). Ensemble input may inform a Tier 2 recommendation but never substitutes for the operator's decision.

**Default** — when tier assignment is itself uncertain, treat the decision as one tier higher, and record why.

**Conditional — run manifests:** an unattended launch (Dagu, Ralph, scheduled agents) is Tier 2 the first time its shape is approved. The approval produces a bounded run manifest — scope, tool allowlist, budget, expiry. Later launches that match an unexpired manifest are Tier 1. Any broadening of the manifest returns to Tier 2.

### Execution state machine

Adjudicated work moves prepare → adjudicate → authorized → execute → verify. Authorization binds to the exact scope in the decision packet; if execution drifts outside that scope (new files, new targets, new risk class), the authorization is void and the tier question is asked again from the new facts. Verification after acting is part of the ladder, not optional: use the existing test gates, stop-time verification, and verification-before-completion discipline as the verify stage.

### Committee protocol

- Run committees in isolated subagent contexts or a workflow, never inline in the main thread; the main thread receives only the verdict and packet.
- Assign distinct stances: at minimum an advocate, a skeptic tasked with concrete failure scenarios, and an operator-proxy grounded in the roots and memory files. Add risk/ops or domain stances when the decision warrants.
- **Hard Rule — cross-model dissent:** at least one adversarial stance must run on a different model family via the consult lanes (Ensemble Consultation owns the lane mechanics and consultant preamble). Same-family committees share blind spots and rubber-stamp each other.
- The framing agent is not a voter, and no reviewer evaluates its own authored artifact. Reviewers form positions independently before any synthesis.
- Argument runs positions → one rebuttal round → final positions, capped at two rounds (the Ensemble Consultation round cap generalizes here). Deadlock, timeout, or missing evidence escalates; it never silently proceeds.

### Verdict rule

- Proceed requires: no unresolved HIGH or CRITICAL objection after rebuttal, every material claim tied to named evidence, and deterministic checks (tests, lint, dry-runs) passing where they exist.
- A specific blocker — one naming a concrete failure scenario — cannot be outvoted. Vague unease without a scenario is noted as dissent but does not block.
- Confidence numbers are tiebreak metadata, not the decision mechanism. Fail closed: when the verdict is ambiguous, escalate to the operator or downgrade to the safest available action.

### Decision packets and assumption ledger

- Every Tier 1 adjudication records a decision packet in the existing authorized checkpoint/artifact or chat when the user forbids new notes: the decision, options considered, dissent verbatim, the reversal path, and the bound scope (files, branch, budget, expiry) the approval covers. When the decision is embodied in a durable artifact, the packet also records the reviewed candidate/version and final verdict required by Ensemble Consultation; do not duplicate that gate here.
- Tier 0 assumptions accumulate in an assumption ledger line ("proceeding on: X") wherever the session already checkpoints state.
- Packets and ledgers must be consumable downstream: surface them in session checkpoints and warm-boot context, and carry the active ledger into subagent prompts. A packet nobody reads is a diary entry, not a control.

### Shadow mode

**Conditional — active until the operator flips it:** shadow mode is ON. Run the full protocol — committees convene, verdicts and packets are written — but Tier 1 proceed verdicts are presented to the operator for the final go instead of auto-executing. Calibration data (verdict vs operator agreement, escalation rate, any false-clears) accumulates in the packets. The operator retires shadow mode by editing this line to OFF in the source component; do not treat accumulated agreement as implicit permission to flip it.

### Interlocks

- Hard Boundaries, Shell Risk Screening, protected paths, and enforced runtime gates always outrank a committee verdict; a proceed verdict never authorizes what an enforced gate blocks.
- Consult-lane mechanics — preamble, sandbox rules, model selection, session state — are owned by Ensemble Consultation and are not restated by callers of this ladder.
- Interactive-by-design surfaces (steering questionnaires, operator quizzes, intake dialogues) are exempt: their human interaction is the deliverable, not a gate to convert.

> **Extension point:** Project-specific tier overrides, additional Tier 2 classes, and named run-manifest locations go here.
