import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/*
 * W3-T2 Lane A: harness tests for the ccc-python-proof-adapter template.
 *
 * These tests exec the real python3 adapter (stdlib only) on fixture inputs
 * and assert its fail-closed refusal contract. The adapter MUST refuse —
 * never pass — any run whose evidence would be vacuous or malformed.
 *
 * Conventions follow run-verification-command.test.ts / ccc-campaign-proof-execution.test.ts:
 * exec external tooling via node:child_process, resolve workspace paths from import.meta.url.
 */

const workspaceRoot = fileURLToPath(new URL("../../../../", import.meta.url));
const adapterDir = `${workspaceRoot}templates/ccc-python-proof-adapter`;
const adapterPath = `${adapterDir}/verify_wrapper.py`;
const fixturesDir = `${adapterDir}/fixtures`;

const python3 = process.platform === "win32" ? "python" : "python3";

interface AdapterRun {
  status: number;
  stdout: string;
  stderr: string;
}

function runAdapter(args: readonly string[]): AdapterRun {
  try {
    const stdout = execFileSync(python3, [adapterPath, ...args], {
      encoding: "utf8",
      timeout: 60_000,
      env: { ...process.env, PYTHONIOENCODING: "utf8" },
    });
    return { status: 0, stdout, stderr: "" };
  } catch (error) {
    const failure = error as {
      status?: number;
      stdout?: string;
      stderr?: string;
    };
    return {
      status: failure.status ?? -1,
      stdout: failure.stdout ?? "",
      stderr: failure.stderr ?? "",
    };
  }
}

function parseJsonOutput(stdout: string): Record<string, unknown> {
  return JSON.parse(stdout) as Record<string, unknown>;
}

const EVIDENCE_KEYS = [
  "clauseResults",
  "negativeControlResults",
  "passed",
  "phase",
  "positiveCaseResults",
  "proofId",
  "schema",
  "sourceCommit",
  "sourceTree",
] as const;

describe("ccc-python-proof-adapter fail-closed evidence contract", () => {
  it("passes a healthy fixture target emitting exact ccc-prd.proof-evidence.v2 evidence", () => {
    const run = runAdapter([
      "--proof-id",
      "PROOF-W3T2-FIXTURE",
      "--source-commit",
      "5".repeat(40),
      "--source-tree",
      "6".repeat(40),
      "--target",
      fixturesDir,
    ]);

    expect(run.status).toBe(0);
    const evidence = parseJsonOutput(run.stdout);
    expect(Object.keys(evidence).sort()).toEqual([...EVIDENCE_KEYS]);
    expect(evidence.schema).toBe("ccc-prd.proof-evidence.v2");
    expect(evidence.phase).toBe("task");
    expect(evidence.passed).toBe(true);
  });

  it("refuses-mock-zero-proof-output: zero positive cases is a refusal, never a pass", () => {
    const run = runAdapter([
      "--proof-id",
      "PROOF-W3T2-MOCKZERO",
      "--source-commit",
      "5".repeat(40),
      "--source-tree",
      "6".repeat(40),
      "--target",
      `${fixturesDir}/../mock-zero-target`,
    ]);

    expect(run.status).not.toBe(0);
    const refusal = parseJsonOutput(run.stdout);
    expect(refusal.kind).toBe("execution_refused");
    expect(refusal.schema).toBe("ccc-prd.proof-terminal-envelope.v2");
    expect(refusal.code).toBe("mock_zero_positive_cases");
    expect(refusal.passed).toBeUndefined();
  });

  it("refuses-missing-clause-result: evidence with no clause results must fail closed", () => {
    const run = runAdapter([
      "--proof-id",
      "PROOF-W3T2-NOCLAUSE",
      "--source-commit",
      "5".repeat(40),
      "--source-tree",
      "6".repeat(40),
      "--target",
      `${fixturesDir}/../no-clause-target`,
    ]);

    expect(run.status).not.toBe(0);
    const refusal = parseJsonOutput(run.stdout);
    expect(refusal.kind).toBe("execution_refused");
    expect(refusal.code).toBe("missing_clause_results");
  });

  it("refuses-malformed-evidence-json: unparseable upstream report JSON is a refusal", () => {
    const run = runAdapter([
      "--proof-id",
      "PROOF-W3T2-MALFORMED",
      "--source-commit",
      "5".repeat(40),
      "--source-tree",
      "6".repeat(40),
      "--target",
      `${fixturesDir}/../malformed-target`,
    ]);

    expect(run.status).not.toBe(0);
    const refusal = parseJsonOutput(run.stdout);
    expect(refusal.kind).toBe("execution_refused");
    expect(refusal.code).toBe("malformed_evidence_json");
  });

  it("refuses a failing negative control: aggregate passed must be false and exit nonzero", () => {
    const run = runAdapter([
      "--proof-id",
      "PROOF-W3T2-NEGCTRL",
      "--source-commit",
      "5".repeat(40),
      "--source-tree",
      "6".repeat(40),
      "--target",
      `${fixturesDir}/../broken-negative-control-target`,
    ]);

    expect(run.status).not.toBe(0);
    const refusal = parseJsonOutput(run.stdout);
    expect(refusal.kind).toBe("execution_refused");
    expect(refusal.code).toBe("negative_control_not_closed");
  });
});
