---
"@runfusion/fusion": patch
---

summary: Add a Python proof adapter template emitting canonical proof-evidence.v2 with fail-closed refusals.
category: feature
dev: New templates/ccc-python-proof-adapter (stdlib-only verify_wrapper.py) wraps task verify:<slug> for Python targets, mapping pytest/unittest outcomes to ccc-prd.proof-evidence.v2 clause results, positive cases, and negative controls; refuses mock-zero (no positive cases), missing clause results, malformed evidence JSON, and unclosed negative controls instead of passing. Fixture targets demonstrate each refusal, and a new engine harness test (ccc-python-proof-adapter.test.ts) execs the adapter to pin the refusal contract.
