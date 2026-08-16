---
title: "S01: Python proof adapter template"
type: feature
status: implemented
date: 2026-08-16
slice: S01
milestone: "Python proof adapter"
origin: W3-T2 sealed window (lane A, re-dispatch 1)
---
# S01: Python proof adapter template
## Stack Role
Template only: a `task verify:<slug>` wrapper for Python targets that emits
canonical `ccc-prd.proof-evidence.v2` JSON. No live model, no campaign
wiring, no host integration — this slice delivers the adapter template, its
fixture targets, and the engine harness tests that pin its refusal contract.
## Evidence contract
Exact closed key set (no extras): `schema` (literal
`ccc-prd.proof-evidence.v2`), `proofId`, `phase` (`task` or
`final_integrated`), `sourceCommit` and `sourceTree` (40- or 64-hex git
objects), `passed` (boolean), `clauseResults[]` (`clauseId`, `passed`),
`positiveCaseResults[]` (`caseId`, `passed`), `negativeControlResults[]`
(`controlId`, `passed`). Result ids match `^[A-Za-z0-9][A-Za-z0-9._:/-]{0,255}$`,
are unique, and are canonically ordered (lexicographic by id). Entries are
bounded (4096 per array). Aggregate `passed` must equal the conjunction of
every member result. Zero total results is invalid; zero positive cases is a
`mock_zero_positive_cases` refusal — vacuous proof never passes.
## Clause mapping
Test-name prefixes in the target suite map to evidence fields:
`test_case_*` → positive cases, `test_clause_*` → clause results,
`test_negctrl_*` → negative controls; shared identifiers AND-merge.
Runner is pytest's logreport API when importable, else a stdlib unittest
harness; the recorded demo ran under unittest.
## Refusals
`mock_zero_positive_cases`, `missing_clause_results`,
`malformed_evidence_json` (invalid JSON, wrong/extra keys, non-boolean
passed, duplicate or unordered ids, inconsistent aggregate),
`negative_control_not_closed`. Every refusal exits non-zero with
`REFUSED <code>: <message>` on stderr; nothing prints on stdout.
## File scope
- `templates/ccc-python-proof-adapter/` — `verify_wrapper.py` (stdlib only),
  `fixtures/` working target, four refusal-target dirs, README.
- `packages/engine/src/__tests__/ccc-python-proof-adapter.test.ts` — execs
  the adapter on fixture inputs.
## Tests
Named refusals demonstrated RED-first against a stub, then green against the
real adapter: `refuses-mock-zero-proof-output`,
`refuses-missing-clause-result`, `refuses-malformed-evidence-json` (5/5
passing; evidence in `orchestration/evidence/laneA-red.txt`,
`laneA-green.txt`, `laneA-green2.txt`, `laneA-fixture-demo.txt`).
Evidence class: FAKE-TESTED (fixture mechanics; no live model).
