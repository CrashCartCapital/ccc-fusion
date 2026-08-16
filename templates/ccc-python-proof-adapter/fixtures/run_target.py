#!/usr/bin/env python3
"""Fixture target runner for the ccc-python-proof-adapter template.

Runs the target suite under pytest when importable (using pytest's own
logreport API — no text parsing), falling back to a stdlib unittest harness
with equivalent outcome capture. Writes verify-report.json consumed by
verify_wrapper.py.

Test-name conventions define the evidence mapping (discovery requires the
 customary test_ prefix):
  test_case_<name>     -> positive case    case.<name>
  test_clause_<aspect> -> clause result    clause.<aspect>
  test_negctrl_<label> -> negative control control.<label>
Tests sharing a tag AND-merge into one result (any failure fails the group).
"""

import json
import sys
import unittest

REPORT_PATH = "verify-report.json"


def new_report():
    return {"clauseResults": [], "positiveCaseResults": [], "negativeControlResults": []}


def classify(name, passed, report):
    stripped = name[len("test_"):] if name.startswith("test_") else name
    if stripped.startswith("case_"):
        label = stripped[len("case_"):]
        _upsert(report["positiveCaseResults"], "caseId", "case." + label, passed)
    elif stripped.startswith("clause_"):
        aspect = stripped[len("clause_"):]
        _upsert(report["clauseResults"], "clauseId", "clause." + aspect, passed)
    elif stripped.startswith("negctrl_"):
        label = stripped[len("negctrl_"):]
        _upsert(report["negativeControlResults"], "controlId", "control." + label, passed)
    else:
        # Unclassified tests still count as positive evidence: an unnamed
        # test that fails must never be silently dropped (fail-closed bias).
        _upsert(report["positiveCaseResults"], "caseId", "case." + stripped, passed)


def _upsert(entries, id_key, identifier, passed):
    for existing in entries:
        if existing[id_key] == identifier:
            existing["passed"] = existing["passed"] and passed
            return
    entries.append({id_key: identifier, "passed": passed})


def run_pytest():
    try:
        import pytest
    except ImportError:
        return None

    outcomes = {}

    class Collector:
        def pytest_runtest_logreport(self, report):
            name = report.nodeid.rsplit("::", 1)[-1]
            if report.when == "setup" and report.outcome != "passed":
                outcomes[name] = False
            elif report.when == "call" or name not in outcomes:
                outcomes[name] = report.outcome == "passed"

    exit_code = pytest.main(
        ["-q", "--tb=no", "-p", "no:cacheprovider"],
        plugins=[Collector()],
    )
    report = new_report()
    for name, passed in outcomes.items():
        classify(name, passed, report)
    report["_exit_code"] = int(getattr(exit_code, "value", exit_code) != 0)
    return report


def run_unittest():
    loader = unittest.TestLoader()
    suite = loader.discover(".", pattern="test_*.py")
    # Capture method names BEFORE running: TestSuite.run() releases tests as
    # they execute (_cleanup), so a post-run walk would see an empty suite.
    method_names = [case._testMethodName for case in _iter_cases(suite)]
    result = unittest.TextTestRunner(verbosity=0).run(suite)
    not_passed = set()
    for test, _traceback in result.failures + result.errors + result.skipped:
        not_passed.add(test._testMethodName)
    report = new_report()
    for name in method_names:
        classify(name, name not in not_passed, report)
    if not method_names:
        report["_discovered_nothing"] = True
    report["_exit_code"] = 0 if result.wasSuccessful() else 1
    return report


def _iter_cases(suite):
    for item in suite:
        if item is None:
            continue
        if isinstance(item, unittest.TestSuite):
            for case in _iter_cases(item):
                yield case
        else:
            yield item


def main():
    report = run_pytest()
    used = "pytest"
    if report is None:
        report = run_unittest()
        used = "unittest"
    report["_runner"] = used
    for key in ("clauseResults", "positiveCaseResults", "negativeControlResults"):
        report[key].sort(key=lambda entry: sorted(entry.items()))
    with open(REPORT_PATH, "w", encoding="utf-8") as handle:
        json.dump(report, handle, sort_keys=True)
    sys.stderr.write("runner={} exit={}\n".format(used, report.get("_exit_code")))
    # Runner exit status is NOT the proof verdict; the wrapper decides.
    sys.exit(0)


if __name__ == "__main__":
    main()
