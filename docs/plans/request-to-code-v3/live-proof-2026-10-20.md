# Installed spec and control proof — 2026-10-20

Current successor: [the repaired installed live spec proof](./repaired-live-spec-2026-10-20.md), after [source validation](./decision-context-validation-2026-10-20.md). This report preserves the actual pre-repair installed outcomes; the source repair does not change those verdicts.

**PARTIAL. Actual trials ran; neither live proof passed.** The operator typed both renewed authority digests. Source at dispatch was clean `5e5627ffdb7ee55dae0252b3a9a653ae9a56f3ee` on `agent/request-to-code-v3`. Installed sourcea520 has the same production bytes as97f, manifest `96b2c011772f570050ff28874a59e9c13a8937a36c727ec1f4a72a8b65310b65`. The prior canonical proof remains51/51 groups,1410 assertions,0 failures/skips/non-loopback attempts, clean owned PostgreSQL teardown. Source and installed bytes were rechecked before dispatch; no product bytes changed during these trials.

Original charge, custody and implementation history remain in [the October19 report](./continuation-2026-10-19.md). [The earlier October20 admission checkpoint](./live-admission-2026-10-20.md) records the first confirmed receipts refusing insufficient time. The renewed windows passed time-fit admission; no deadline or gate was bypassed.

## Real operator journey

Target: `/private/tmp/ccc-planning-i2-20261019-clock-rescue-terminal/target`, project `proj_f299c2f25a974c94`, B0 `6c804de51b70ec47a804d52ffafd8d7d60af6c1b`, tree `577199f03fd1c02fe38187b85e73708f4ba073a0`, branchmain, no remotes. The executable was that root's `install/node_modules/.bin/fn`, with isolated HOME/TMPDIR and only the owned PostgreSQL URL50656. All model routes were the three approved exact pins. No credential, provider configuration, dependency, release, main or dashboard change occurred.

| Action | Observed result |
| --- | --- |
| Spec start twice | Exit0 in2104/1979ms; same `ccc-plan:dfa52bddf27d762b5055d48d`, taskKB-001, revision1. |
| Normal human status | Exit0 in896ms at awaiting_intent; showed the question, both choices, decisionID and answer syntax. |
| Answer | Exit0 in1479ms; revision1→2; answer artifact `cccplan-r002-operator-answer1-v01`. |
| Spec continuation | Failed `CCC_PLANNING_INTERNAL_ERROR` at preflight replay before another model call.15 planning reservations total,9 preflight,0 research fetches/bytes. |
| Control start | Exit0 in1956ms; `ccc-plan:86d224dde723e99f67e25d2c`, taskKB-002, revision1. |
| Pause during active GLM intent | Exit1 in1843ms, `CCC_PLANNING_CONTROL_PENDING`. Same dispatched intent attempt remained unreconciled. |
| Control cancel | Exit1 in1838ms, same pending refusal. |
| Duplicate cancel | Exit1 in1836ms, same refusal; no new control sequence. |
| Resume failed spec | Expected exit1 `CCC_PLANNING_RUN_TERMINAL`,1474ms. Positive pause→resume was NOT OBSERVED. |
| Missing start flags | Expected exit2 `PLAN_USAGE`,1333ms with owned database stopped. |

No test replay or model stub replaced these operator commands. I had prior source and earlier proof knowledge, so this is an agent operator-proxy test, not fresh novice discoverability or actual human acceptance. Terminal functionality is PARTIAL; question discoverability is observed, but question context integrity failed. Visual design is NOT APPLICABLE to this nonvisual CLI proof.

## Confirmed answer-provenance defect

The model's decision body used the correct admission-request artifact key but a64-zero digest in `context`. Its immutable envelope inputs bound the actual request digest `334ec61dd35ced47e44f4644b0b4c80363aa509eb9a8c49e545542e450d35be0`. Shape validation accepted this bad reference. Publication, displayed question and answer admission did not reject the semantic mismatch. The answer committed revision2.

Read-only extraction and the current pure provenance predicate show the answer is not a valid current input: it refers to a question whose context digest is absent from that question's envelope inputs. Preflight replay loads the current answer and fails this provenance check. Controller diagnostics map that fixed revision refusal to the generic internal-error code. This is a different failure from the historical research failure, which remains separately UNVERIFIED.

The guard that rejects the bad answer provenance is correct. It must not be relaxed, old artifacts must not be rewritten, and the failed terminal run must not be revived. The narrow repair is to enforce the same existing context-binding rule before question publication and before answer mutation, and preserve its fixed diagnostic code.

## Cancellation settlement boundary

The control intent attempt is `ccc-plan-attempt-d7fe5280f9c707b518b26564f5243fefebaffda2c0b72ee808602f757699f7d7`, requested through `glm/glm-5.3`. Pause was recorded at18:21:55.115Z; the workflow work item parked `manual-required` at18:21:55.377Z, about262ms later, with `CCC_PLANNING_DESCENDANTS_UNSETTLED` and no lease owner. This supports fast observer response. It does not establish completed cancellation or a known upstream result.

The two trials have25 dispatched reservations and24 terminal call events. One control call is still `dispatched_unknown`. Contract D45 and the core settlement guard explicitly refuse cancellation completion while such a call exists. The run anchor remains running with pending cancel/controlSeq2 while its work item is manually parked. No closure-unconfirmed attempt fact was emitted. The local process tree was later stopped and independently shown empty; the provider outcome remains unknown. Do not turn that unknown into a fabricated terminal receipt or claim upstream compute terminated.

A compliant remedy needs to distinguish proven local shutdown from unresolved provider outcome without weakening known-effect, lease-fencing or cancellation gates. That design remains under investigation. No timeout, ledger row, model route or cancellation rule was changed to manufacture success.

## Proof verdicts

| Gate | Current verdict |
| --- | --- |
| V00 | NOT PASSED; request-to-code delivery remains unproved. |
| V01 | PASS for current installed admission/idempotency/usage and previously recorded model/permission/budget/tamper refusals. No branch/ref change. |
| V02 / I1 | FAIL after answer at revision2; no complete spec, source verification, task graph or oracle hash. |
| V03 | PARTIAL/FAIL: question display and answer timing observed; active pause/cancel settlement failed; valid paused→resume not observed. Terminal-resume refusal works. |
| V04 / I2 | BLOCKED by the exhausted SafeExec checkout retry; no live build. |
| V05 | BLOCKED until terminal requirements pass. |

Campaign certificate IDs `[]`; oracle hash absent. All three approved pins appear in dispatch evidence; full GLM and MiniMax also have checked model-produced artifacts, and the nine checked fidelity probes cover the pinned preflight routes. Reservations are budget accounting evidence, not a claim of25 billable/upstream-completed requests. Actual cost remains subscription_unknown. Implementation and review/proof allocations stayed0.

## Setup failures and cleanup

An initial owned PostgreSQL restart failed with macOS's `postmaster became multithreaded during startup` and a hint to set a valid LC_ALL. The implementation agent prematurely started the serve helper before checking that failure; task1433 exited against the stopped database and its process group had0 descendants. A retry changed only the owned server's environment toLANG=C/LC_ALL=C, started successfully asPID58513 on50656, and preserved both logs. No runtime package or authority body changed.

The real serve was task1434,PID59036, loopback51898. Its exact task label/status and process command were checked before supported teardown; result stopped=true, descendantsRemaining=0. Owned PG58513 was then checked against its data path/port/process command and stopped with pg_ctl0; postmaster.pid is absent. Data and failed-proof scratch are retained.

Target HEAD/tree/branch/refs/tracked status are unchanged. The full trial, including daemon startup/shutdown, changed ignored `.fusion` bookkeeping: project.json, agents directory and engine lock files. No post-serve/pre-admission full inventory was captured, so these changes cannot be attributed solely to planning; zero ignored-file mutation is NOT PROVEN. Stale lock bookkeeping is retained as forensic evidence, not blindly deleted. No raw lock/session values were copied. All104 Git worktrees remain retained; no prune, remote action or main merge occurred.

## Evidence and next work

Exact commands, outputs, timings, authority bodies, artifact hashes, pure predicate findings, call/lease metadata and cleanup witnesses are committed under `.archive/custody-20261020/live-execution/`, with a file-hash manifest. External originals are `/private/tmp/ccc-planning-i2-20261019-clock-rescue-terminal/evidence/live-20261020/executed/`. Queries used only the owned database; diagnostic extraction was read-only and omitted prompts, raw responses and credential/session values.

Proceed with [the focused context repair plan](./decision-context-repair-2026-10-20.md). Preserve unknown cancellation evidence and investigate its contract seam independently. Source changes require fresh tests/review/offline proof and a new installed runtime before further live proof. Existing failed/manual runs are not reset or replayed. Do not issue another receipt prompt until a concrete repaired candidate is installed and qualified. Main, live build and dashboard remain gated.
