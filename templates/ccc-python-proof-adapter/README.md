# ccc-python-proof-adapter

A `task verify:<slug>` wrapper TEMPLATE for Python targets. The adapter runs a
target's pytest (or unittest fallback) suite, maps outcomes to canonical
`ccc-prd.proof-evidence.v2` JSON on stdout, and REFUSES — never passes — any
run whose evidence would be vacuous or malformed. Fail-closed everywhere.

`templates/` is a new top-level directory because `packs/` holds AGENTS.md
instruction packs — a different artifact class than runnable proof adapters.

## Usage as `task verify:<slug>`

The adapter is a single stdlib-only Python file. A proof target directory
contains `verify_manifest.json` (bare `report_command` + `report_file`) whose
command emits a raw report; the adapter validates it and prints the sealed
evidence envelope. Taskfile wiring:

```yaml
verify:<slug>:
  cmds:
    - >
      python3 templates/ccc-python-proof-adapter/verify_wrapper.py
      --proof-id PROOF-<slug>
      --source-commit <40-or-64-hex-commit>
      --source-tree <40-or-64-hex-tree>
      --target <target-dir>
```

On success (exit 0) the adapter prints one `ccc-prd.proof-evidence.v2` JSON
object with the exact closed key set
`schema, proofId, phase, sourceCommit, sourceTree, passed, clauseResults,
positiveCaseResults, negativeControlResults`. On any refusal it prints
`REFUSED <code>: <message>` to stderr and exits non-zero. Zero positive cases
is always a refusal, never a pass.

## Clause-result mapping

`fixtures/run_target.py` discovers tests by name prefix and AND-merges tests
sharing an identifier (any failure fails the group). Unclassified test names
still count as positive evidence — a failing unnamed test is never silently
dropped (fail-closed bias).

| pytest / unittest test name | evidence field        | identifier        |
| --------------------------- | --------------------- | ----------------- |
| `test_case_<name>`          | `positiveCaseResults` | `case.<name>`     |
| `test_clause_<aspect>`      | `clauseResults`       | `clause.<aspect>` |
| `test_negctrl_<label>`      | `negativeControlResults` | `control.<label>` |

Outcome mapping: `passed`/`PASSED` → `passed: true`; `failure`/`FAILED`,
`error`/`ERROR` → `passed: false`; skipped tests do not create results. The
runner uses pytest's logreport API when pytest is importable (no text
parsing), and falls back to a stdlib `unittest` harness with equivalent
outcome capture. The fixture demo ran under **unittest** in this workspace
(pytest 8.4.2 is importable for development but the demo evidence in
`orchestration/evidence/laneA-fixture-demo.txt` shows the unittest runner;
either path produces identical report shape).

## Mock-zero refusal

`REFUSED mock_zero_positive_cases` — a report with zero positive cases is
vacuous proof and refuses. This is the core anti-mock invariant: a target
whose "tests" never assert anything positive can never emit passing evidence.
The remaining refusal codes:

- `missing_clause_results` — zero clause results proves nothing about spec
  clause coverage.
- `malformed_evidence_json` — report is not valid JSON, has wrong/extra/
  missing keys, non-boolean `passed`, duplicate ids, non-canonical ordering,
  or aggregate `passed` inconsistent with its members.
- `negative_control_not_closed` — a negative control that failed to be
  refused/handled (`passed: false`) means the target accepts bad input.

## Fixture target inventory

| Directory                             | Demonstrates                                              |
| ------------------------------------- | --------------------------------------------------------- |
| `fixtures/`                           | Working target: `run_target.py` + `test_fixture_target.py` with one planted negative control (`test_negctrl_garbage_input_is_refused`) that FAILS CLOSED; emits `verify-report.json` via pytest-or-unittest |
| `mock-zero-target/`                   | Static report with zero positive cases → `mock_zero_positive_cases` refusal |
| `no-clause-target/`                   | Static report with zero clause results → `missing_clause_results` refusal |
| `malformed-target/`                   | Not-JSON report → `malformed_evidence_json` refusal        |
| `broken-negative-control-target/`     | Negative control `passed: false` → `negative_control_not_closed` refusal |

## Harness tests

`packages/engine/src/__tests__/ccc-python-proof-adapter.test.ts` execs the
real `python3` adapter against these fixture inputs and asserts the refusal
contract: `refuses-mock-zero-proof-output`, `refuses-missing-clause-result`,
`refuses-malformed-evidence-json` (plus fixture-pass and
negative-control-fail assertions). Run with:

```
cd packages/engine && npx vitest run --project=engine-default \
  src/__tests__/ccc-python-proof-adapter.test.ts
```

Evidence class: FAKE-TESTED (fixture mechanics; no live model).
