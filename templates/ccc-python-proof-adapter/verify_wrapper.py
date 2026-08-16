#!/usr/bin/env python3
"""ccc-python-proof-adapter: `task verify:<slug>` wrapper template for Python targets.

Runs a Python test target's report command (pytest, falling back to unittest —
see run_target.py), reads the resulting verify-report.json, and emits CANONICAL
`ccc-prd.proof-evidence.v2` JSON on stdout — the exact contract enforced by
packages/core/src/ccc-campaign/proof-attempt.ts (prepareProofEvidenceV2) and
typed in packages/core/src/ccc-campaign/types.ts (CccCampaignProofEvidenceV2).

FAIL-CLOSED CONTRACT — every refusal exits 1 and prints a
ccc-prd.proof-terminal-envelope.v2 execution_refused envelope, never evidence:
  mock_zero_positive_cases    run reports ZERO positive cases: a refusal,
                              never a pass (vacuous/mock-zero proof)
  missing_clause_results      no clause-scoped results at all
  malformed_evidence_json     upstream report missing/unparseable/invalid
  negative_control_not_closed a planted negative control did not fail closed
  target_failed               a clause or positive case failed

Pure python3 stdlib. See README.md for clause mapping and Taskfile wiring.
"""

import argparse
import json
import re
import subprocess
import sys

SCHEMA_EVIDENCE = "ccc-prd.proof-evidence.v2"
SCHEMA_ENVELOPE = "ccc-prd.proof-terminal-envelope.v2"

IDENTIFIER_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:/-]{0,255}$")
GIT_OBJECT_PATTERN = re.compile(r"^(?:[0-9a-f]{40}|[0-9a-f]{64})$")
MAX_PROOF_EVIDENCE_RESULTS = 4096
MAX_PROOF_EVIDENCE_BYTES = 131072

REFUSAL_CODES = frozenset((
    "mock_zero_positive_cases",
    "missing_clause_results",
    "malformed_evidence_json",
    "negative_control_not_closed",
    "target_failed",
))


class Refusal(Exception):
    """Fail-closed refusal carrying an execution_refused code."""

    def __init__(self, code, message):
        if code not in REFUSAL_CODES:
            raise ValueError("unknown refusal code: {}".format(code))
        super(Refusal, self).__init__(message)
        self.code = code
        self.message = message


def canonical_json(value):
    """Byte-exact twin of @fusion/core canonicalCccPrdJson (see
    packages/core/src/ccc-prd/contract.ts): object keys sorted by UTF-16 code
    unit, `,`/`:` separators, no whitespace, ASCII-escaped strings."""

    def serialize(item):
        if item is None:
            return "null"
        if item is True:
            return "true"
        if item is False:
            return "false"
        if isinstance(item, str):
            return json.dumps(item, ensure_ascii=True)
        if isinstance(item, int):
            return str(item)
        if isinstance(item, list):
            return "[" + ",".join(serialize(entry) for entry in item) + "]"
        if isinstance(item, dict):
            keys = sorted(item.keys(), key=lambda key: [ord(char) for char in key])
            return "{" + ",".join(
                json.dumps(key, ensure_ascii=True) + ":" + serialize(item[key])
                for key in keys
            ) + "}"
        raise ValueError("non-canonical value: {!r}".format(item))

    return serialize(value)


def require_identifier(value, label):
    if not isinstance(value, str) or not value or value != value.strip():
        raise Refusal("malformed_evidence_json", "{} must be a non-empty string".format(label))
    if not IDENTIFIER_PATTERN.match(value):
        raise Refusal(
            "malformed_evidence_json",
            "{} is not a safe identifier: {!r}".format(label, value),
        )
    return value


def require_git_object(value, label):
    if not isinstance(value, str) or not GIT_OBJECT_PATTERN.match(value):
        raise Refusal(
            "malformed_evidence_json",
            "{} must be a 40- or 64-character lowercase hex git object id".format(label),
        )
    return value


def require_result_list(value, id_key, label):
    """Validate one results array per proof-attempt.ts requireEvidenceResults:
    bounded, exact closed key set {<idKey>, passed}, unique ids, canonical order."""
    if not isinstance(value, list) or len(value) > MAX_PROOF_EVIDENCE_RESULTS:
        raise Refusal("malformed_evidence_json", "{} must be a bounded array".format(label))
    seen = set()
    results = []
    for index, entry in enumerate(value):
        if not isinstance(entry, dict) or set(entry.keys()) != {id_key, "passed"}:
            raise Refusal(
                "malformed_evidence_json",
                "{} entry {} must have exactly the keys {{{}, passed}}".format(label, index, id_key),
            )
        identifier = require_identifier(entry[id_key], "{} entry {} id".format(label, index))
        if identifier in seen:
            raise Refusal("malformed_evidence_json", "{} has duplicate id {}".format(label, identifier))
        seen.add(identifier)
        if not isinstance(entry["passed"], bool):
            raise Refusal(
                "malformed_evidence_json",
                "{} entry {} passed must be boolean".format(label, index),
            )
        results.append({id_key: identifier, "passed": entry["passed"]})
    ordered = sorted(results, key=lambda entry: entry[id_key])
    if canonical_json(results) != canonical_json(ordered):
        raise Refusal("malformed_evidence_json", "{} must be canonically ordered by id".format(label))
    return results


def load_manifest(target_dir):
    try:
        with open(target_dir + "/verify_manifest.json", "r", encoding="utf-8") as handle:
            manifest = json.load(handle)
    except (OSError, ValueError):
        raise Refusal(
            "malformed_evidence_json",
            "target {} has no parseable verify_manifest.json".format(target_dir),
        )
    if not isinstance(manifest, dict):
        raise Refusal("malformed_evidence_json", "verify_manifest.json must be an object")
    report_command = manifest.get("report_command")
    if not isinstance(report_command, list) or not report_command \
            or not all(isinstance(part, str) for part in report_command):
        raise Refusal(
            "malformed_evidence_json",
            "verify_manifest.json report_command must be a non-empty list of strings",
        )
    report_file = manifest.get("report_file", "verify-report.json")
    if not isinstance(report_file, str) or not report_file or "/" in report_file:
        raise Refusal("malformed_evidence_json", "verify_manifest.json report_file must be a bare filename")
    return report_command, report_file


def run_target(target_dir):
    """Run the target's report command and parse the resulting report JSON.

    The report command (normally `python3 run_target.py`) executes the suite
    under pytest — falling back to unittest when pytest is unavailable — and
    writes verify-report.json with clauseResults / positiveCaseResults /
    negativeControlResults. Synthetic refusal fixtures write it directly.
    """
    report_command, report_file = load_manifest(target_dir)
    subprocess.run(
        report_command,
        cwd=target_dir,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    try:
        with open(target_dir + "/" + report_file, "r", encoding="utf-8") as handle:
            return json.load(handle)
    except (OSError, ValueError):
        raise Refusal(
            "malformed_evidence_json",
            "runner report {} is missing or not valid JSON".format(report_file),
        )


def build_evidence(report, args):
    if not isinstance(report, dict):
        raise Refusal("malformed_evidence_json", "verify-report.json must be an object")
    clause_results = require_result_list(report.get("clauseResults"), "clauseId", "clause results")
    positive_results = require_result_list(
        report.get("positiveCaseResults"), "caseId", "positive case results",
    )
    negative_results = require_result_list(
        report.get("negativeControlResults"), "controlId", "negative control results",
    )

    if len(clause_results) == 0:
        raise Refusal(
            "missing_clause_results",
            "evidence must carry at least one clause result; a clause-less run proves nothing",
        )
    if len(positive_results) == 0:
        raise Refusal(
            "mock_zero_positive_cases",
            "zero positive cases reported - this is a refusal (mock-zero), never a pass",
        )
    if report.get("_discovered_nothing"):
        raise Refusal(
            "malformed_evidence_json",
            "runner discovered zero tests; an empty suite is not evidence",
        )
    failing_negative = [entry["controlId"] for entry in negative_results if not entry["passed"]]
    if failing_negative:
        raise Refusal(
            "negative_control_not_closed",
            "negative control(s) did not fail closed: {}".format(",".join(failing_negative)),
        )
    failing_clauses = [entry["clauseId"] for entry in clause_results if not entry["passed"]]
    failing_cases = [entry["caseId"] for entry in positive_results if not entry["passed"]]
    if failing_clauses or failing_cases:
        raise Refusal(
            "target_failed",
            "failing clauses [{}] / cases [{}]".format(
                ",".join(failing_clauses), ",".join(failing_cases),
            ),
        )

    return {
        "schema": SCHEMA_EVIDENCE,
        "proofId": require_identifier(args.proof_id, "proof id"),
        "phase": "task",
        "sourceCommit": require_git_object(args.source_commit, "source commit"),
        "sourceTree": require_git_object(args.source_tree, "source tree"),
        "passed": True,
        "clauseResults": clause_results,
        "positiveCaseResults": positive_results,
        "negativeControlResults": negative_results,
    }


def emit_evidence(evidence):
    canonical = canonical_json(evidence)
    if len(canonical.encode("utf-8")) > MAX_PROOF_EVIDENCE_BYTES:
        raise Refusal("malformed_evidence_json", "evidence exceeds 131072 canonical bytes")
    sys.stdout.write(canonical + "\n")
    sys.exit(0)


def emit_refusal(refusal, args):
    envelope = {
        "schema": SCHEMA_ENVELOPE,
        "kind": "execution_refused",
        "proofId": args.proof_id,
        "phase": "task",
        "sourceCommit": args.source_commit,
        "sourceTree": args.source_tree,
        "code": refusal.code,
        "message": refusal.message,
    }
    sys.stdout.write(canonical_json(envelope) + "\n")
    sys.stderr.write("REFUSED {}: {}\n".format(refusal.code, refusal.message))
    sys.exit(1)


def main(argv=None):
    parser = argparse.ArgumentParser(description="ccc-python-proof-adapter verify wrapper")
    parser.add_argument("--proof-id", required=True)
    parser.add_argument("--source-commit", required=True)
    parser.add_argument("--source-tree", required=True)
    parser.add_argument("--target", required=True, help="directory containing verify_manifest.json")
    args = parser.parse_args(argv)

    try:
        require_identifier(args.proof_id, "proof id")
        require_git_object(args.source_commit, "source commit")
        require_git_object(args.source_tree, "source tree")
        report = run_target(args.target)
        evidence = build_evidence(report, args)
    except Refusal as refusal:
        emit_refusal(refusal, args)

    emit_evidence(evidence)


if __name__ == "__main__":
    main()
