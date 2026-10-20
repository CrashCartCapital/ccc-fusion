# Repaired installed live spec proof — 2026-10-20

**FAIL for the complete live spec; PASS for the repaired decision-context path.** The human-confirmed fresh run admitted idempotently, displayed a valid clarification, accepted its answer and continued at revision 2. It then stopped in research with `CCC_PLANNING_ITERATION_CAP`. The research role used its 11 permitted calls without publishing the required research evidence. The overall 1,536-call allocation was not exhausted. All 41 dispatches have committed terminal receipts; there are no unknown provider outcomes. Owned services are stopped, and no failed run was retried or relabeled. Control, build, dashboard and main gates remain blocked.

## Identity and authority

The writer is `agent/request-to-code-v3` at source checkpoint `7fd80a4871f2b5aebdd55ff3f9114e14f19a6651`. The actual executable is `/private/tmp/ccc-planning-i2-20261020-repaired-cmRHNE/install/node_modules/.bin/fn`, installed from clean `08eda0bd4eb11eefcd5a68d65c1285c36fcb6df8`, manifest `40dc06ac80bcb1b94f5aef66cc16a4ec334713a78d4662de72518ac1ed69d05c`. Its source matches the independently reviewed and candidate `587356b`, which passed the canonical gate. [Preparation and qualification](./repaired-installed-spec-ready-2026-10-20.md) records the 51-group/1,420-assertion offline proof, seven actual sandbox probes and four installed refusal probes. No production code or installed runtime bytes changed during live execution.

Target: `/private/tmp/ccc-planning-i2-20261020-repaired-cmRHNE/target`, project `proj_dab7461ea0e642b4`, base commit `d924a77bfafb7641af9019d80fa120833f9c2e72`, tree `577199f03fd1c02fe38187b85e73708f4ba073a0`, main branch with no remotes. This is an independent synthetic target, never the CCC-Fusion repository. The request remains 1,443 bytes, SHA256 `334ec61dd35ced47e44f4644b0b4c80363aa509eb9a8c49e545542e450d35be0`.

Human-confirmed digest: `0e338b2d5f7fbd438800e2d74acebf5eea300d4c0e66bf70d101d963dcab6f54`. The original draft remains unconfirmed and immutable. A separate canonical `authority/spec.confirmed.json` contains the exact human confirmation; its file SHA256/parsed receipt digest is `e65e8549761428e0081e30eee13ddac2981c9f7cfcb9c853333c9e8d2f76ac0e`. Authority scope remains spec/full-v2/standard, 1,536 planning calls, zero implementation/review-proof calls, no protected-action entries, no escalation or metered fallback. The only model pins are `glm/glm-5.3`, `glm/glm-5.3-flash`, `minimax/MiniMax-M3` through the configured loopback route.

Before execution, the canonical parser accepted the exact confirmation, time/call fit passed, and fresh full-runtime/qualification/request/owner/target checks matched. Read-only `GET http://127.0.0.1:8092/v1/models` returned all three approved pins; it was not an inference request or proof of upstream availability. The installed workflow subsequently passed nine actual preflight probes. Admission cutoff remains October 20, 2026 6:58:29pm PDT; execution deadline October 21, 2026 1:18:29am PDT.

## Actual operator journey observed

Every command below uses the actual installed executable, isolated HOME/FUSION_HOME/TMPDIR and only the owned PostgreSQL URL `postgresql://postgres@127.0.0.1:54860/fusion`. No inherited credential/billing/provider-route variables reach the CLI children. Source helpers only launch/record the CLI; they do not run an in-process planning scheduler, replay model output or mutate ledger state directly.

| Action | Observed result |
| --- | --- |
| `fn plan start --project proj_dab7461ea0e642b4 --request-file <root>/request/spec-request.md --mode spec --budget-profile standard --authority-receipt <root>/authority/spec.confirmed.json --confirm-authority <human digest> --json`, first call | Exit 0 in 2,171ms, `ccc-plan:ecc21d321d8e8e143de0813d`, task KB-001, revision 1, admitted. |
| Exact same start, second call | Exit 0 in 1,932ms, same run/task/revision, running; no duplicate run. |
| Human-readable `fn plan status` | At awaiting_intent, exit 0 in 873ms, non-null `CCC_PLANNING_AWAITING_INTENT`, checked question/choices and exact answer syntax. |
| `fn plan answer ccc-plan:ecc21d321d8e8e143de0813d --project proj_dab7461ea0e642b4 --question-id ccc-plan-decision-r001-b167e6ecc6490361 --answer "Lowercase by default." --json` | Exit 0 in 869ms, revision 1→2, answer artifact `cccplan-r002-operator-answer1-v01`, running. This answers the admitted synthetic clarification; it is not an active pause/resume/cancel trial. |
| Revision 2 continuation | New real calls passed the old preflight replay failure. Acceptance cases and their review were published; the workflow entered research. |
| Research and terminal status | At `2026-10-20T20:34:55.001Z` (1:34:55pm PDT), the run failed with `CCC_PLANNING_ITERATION_CAP`. Final human/JSON status exited 0 in 1,469/873ms and truthfully reported failure, revision 2, no unreconciled calls and no writers/import. A status command's exit 0 is not a passed campaign. |

The checked question is `cccplan-r001-intent-c797fbebb1d0b208be25-v01`, content SHA256 `b167e6ecc649036116b671ea14ff38a51c2f33679b20133e372767a9dea68448`. Read-only extraction and the pure shared validator confirm its immutable digest and exact context binding: context is `[]`; envelope input is the real admission-request key and digest, not the old 64-zero example. Checked display, transactional answer acceptance and real post-answer provider dispatches support the narrow decision-context repair in live use. They do not establish complete spec acceptance.

## Exact research failure and evidence limits

The terminal run is `ccc-plan:ecc21d321d8e8e143de0813d`, state failed, revision 2, non-null `CCC_PLANNING_ITERATION_CAP`. Its work item is failed at attempt 2, with no lease owner or pending control. The code preserves the known iteration-limit diagnostic instead of turning it into a generic internal error. No guard, call limit, timeout, role, model or source policy was changed during execution.

The 41 dispatched/terminal pairs comprise 12 intent-assessor calls across the two revisions, 9 acceptance-reviewer calls, 11 researcher calls and 9 preflight calls. Every terminal outcome is committed, with requested and effective model equal to one of the three approved pins. “Committed” here establishes the known provider-call outcome, not an accepted planning artifact or a billable-request count. Cost remains `subscription_unknown`.

Three fetch grants settled: one failed and two fetched, totaling 428,526 raw bytes against the 16MiB/run allocation. The two fetched citations identify the same MDN Unicode-character-class documentation page: one direct request and one approved redirect, 214,263 bytes each, with identical raw hash `27882d201d4ebdf4007f859bf1d147f113b58157b03d3cd1373acadc5d7dce54`. Both are inside the frozen source policy and all fetch/byte caps. The two citation artifacts passed stored-content and input-digest checks. They are not two independently verified sources.

No `research_evidence` or `source_verification` artifact was produced. Source verification, design, final specification, task plan, verifier/oracle and final review therefore did not complete. There is no oracle hash, spec-ready receipt or campaign proof certificate. The status projection marks research artifact publication as “committed” because citations exist; its own label says gate completion is checked separately. This must not be interpreted as a passed research gate.

The evidence establishes which bound fired and the missing required output. It does **not** establish why the researcher consumed all 11 calls. Per-turn tool feedback/rejected submissions and the cause of the failed fetch were not retained as safe diagnostic facts; raw provider conversations were intentionally not captured. Repeated fetching of the same page is observed, but its causal role is unproved. Do not blame a provider outage, a schema bug or insufficient global budget from this evidence, and do not raise the cap to manufacture a pass.

The next repair should reproduce the bounded research-role tool/completion behavior offline and add fixed, content-free diagnostic facts if needed. Determine why enough source material did not become a valid research-evidence submission, verify that research and the independent source verifier complete within the existing limits, then rebuild/requalify the installed candidate before preparing another runtime-bound spec receipt. This consumed failed run remains terminal; no in-place repair, reset or live retry is authorized by its receipt.

This is an agent operator-proxy proof with prior source/command knowledge. Scoped functionality is NOT SUPPORTED for a complete spec, while admission and the repaired answer path are SUPPORTED. Usability is PARTIAL: real question, answer and failure-status behavior were observed; fresh novice discoverability and actual human acceptance are not claimed. Visual quality is NOT APPLICABLE to this nonvisual CLI proof.

## Custody, setup and evidence limits

Owned PostgreSQL restarted once with LANG=C/LC_ALL=C as PID 12191 on 54860; data-directory handle and process command were checked. A post-start helper initially expected disabled plugin booleans to print `f`; this schema stores integer 0. Read-only inspection confirmed both optional plugins disabled and zero initial runs/tasks/effect turns. The database was not restarted again, and its data/configuration was not rewritten to satisfy that assertion.

The official serve helper launched Pueue #1464, PID 15310, loopback 58911; its launch helper #1463 completed successfully. Kernel listener inspection showed exactly one loopback listener, with no auto-registration and no reserved 4040 binding. The runtime manifest remained unchanged with both optional plugins disabled. The bounded read-only Pueue watcher observed status and ended at the failed state; it could not start a control or build action.

**Capture gap:** the intended full post-serve/pre-admission inventory failed on an owned IPC socket. The separate newline-delimited start command still ran because the shell command did not enforce that dependency. This was an implementation-agent sequencing error. No full pre-admission inventory is claimed or reconstructed. The later snapshot is explicitly post-admission; it records IPC socket metadata without reading socket content. Pre-dispatch target identity and the post-admission HEAD/tree/refs/Git status match the admitted base. Ignored daemon bookkeeping cannot be attributed solely to planning from these observations.

Exact commands, outputs, timings, confirmed receipt checks, question-binding findings, process handles and status observations are in `/private/tmp/ccc-planning-i2-20261020-repaired-cmRHNE/evidence/live-spec-20261020/`. Capture omits raw lock/session values, provider prompt transcripts and credentials. The actual native workflow retains its immutable planning artifacts in the owned PostgreSQL/task-document stores. Sanitized copies and their file-hash manifest are committed in `.archive/custody-20261020/repaired-live-spec/`.

## Cleanup and final custody

Before teardown, the terminal ledger and actual CLI agreed: 41 dispatched calls, 41 committed terminal events, no unreconciled dispatch, failed work item and no lease owner. The official stop helper checked the exact Pueue label/process identity, stopped only serve task #1464/PID 15310, and reported descendantsRemaining=0. Its loopback 58911 listener is absent. The serve log also contains 42 registered child starts and 42 corresponding exit PIDs, with no unmatched starts. Raw serve output was not copied into the proof bundle.

Owned PostgreSQL PID 12191/54860 was checked against its exact data path/process command, then stopped with `pg_ctl -D /private/tmp/ccc-planning-i2-20261020-repaired-cmRHNE/pg -m fast -w stop`, exit 0. Its PID file is absent, `pg_ctl status` returns 3/no server, and no 54860 listener remains. All three owned Pueue jobs are terminal. Data and forensic evidence are retained; stopping this server is cleanup, not an active-control acceptance test.

After cleanup, full installed-runtime verification still returns the approved 40dc manifest. Target HEAD/tree/refs/remotes and empty Git status match the admitted base and the explicitly post-admission snapshot. Isolated home file hashes are unchanged since that snapshot. The target's ignored engine-lock directory timestamp changed; temporary session files were removed by normal disposal. Their full lifecycle cannot be attributed from a missing pre-admission snapshot. No blanket claim of zero ignored-file mutation is made, and stale bookkeeping is not deleted manually.

Primary main stays untouched; the 104 inventoried worktrees are retained. No prune, new worktree, dependency/runtime change, source repair, model-route mutation, build checkout retry, remote action, dashboard expansion, main merge, publication or release occurred.

## Gates and remaining work

| Gate | Final verdict for this checkpoint |
| --- | --- |
| V00 | NOT PASSED; request-to-code delivery acceptance remains incomplete. |
| V01 | PASS on this repaired image for positive admission/idempotency within 5,000ms; the four installed model/permission/budget/tamper refusals remain separate preparation evidence. |
| V02 / live spec I1 | FAIL at research iteration cap; no complete spec/task graph/oracle output. |
| V03 | PARTIAL: checked question, 869ms answer and revision 1→2 continuation pass. Active pause/resume/cancel settlement remains unbuilt/unproven; no new control trial. |
| V04 / live build I2 | BLOCKED at the exhausted normal checkout retry; no equivalent workaround attempted. |
| V05 | BLOCKED behind terminal CLI requirements; dashboard/main gates unchanged. |

Oracle hash: absent. Spec-ready receipt: absent. Campaign proof-certificate IDs: `[]`. All older failed/manual runs keep their original outcomes. Current next step is the bounded research-role diagnosis and repair described above, followed by fresh qualification before any new live receipt. No new confirmation question is issued for an unprepared candidate.
