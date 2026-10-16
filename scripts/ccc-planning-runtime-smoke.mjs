import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { promisify } from "node:util";

const root = fileURLToPath(new URL("../", import.meta.url));
const engineRequire = createRequire(new URL("../packages/engine/package.json", import.meta.url));
const runFile = promisify(execFile);
const NODE_VERSION = "v24.16.0";
const PNPM_VERSION = "10.33.0";
const PTY_MARKER = "CCC_RUNTIME_PTY_OK";

/* FNXC:CccPlanningRuntime 2026-10-16-12:00:
 * Locked PRD Phase 1 binds the actual host and discovered confinement Node to
 * the pinned runtime before any native probe. No provider, PostgreSQL, scratch
 * files, or persistent store is involved. The separate confinement suite owns
 * Mach-O clone, Seatbelt and lsofSweepArgs proof; this smoke does not claim it.
 */
function assertVersion(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(`CCC_RUNTIME_VERSION_MISMATCH: ${label} requires ${expected}; observed ${actual}`);
  }
}

/** Fixed commands receive an allowlisted environment without shell startup or billing variables. */
export function runtimeChildEnv() {
  return { PATH: process.env.PATH ?? "/usr/bin:/bin", LANG: "C", TERM: "dumb" };
}

async function readPnpmVersion() {
  const { stdout } = await runFile("pnpm", ["--version"], {
    cwd: root, env: runtimeChildEnv(), timeout: 5_000, maxBuffer: 4096,
  });
  return stdout.trim();
}

async function probePty() {
  const pty = engineRequire("node-pty");
  return new Promise((resolve, reject) => {
    let output = "";
    let timedOut = false;
    const child = pty.spawn("/bin/sh", ["-c", `printf '${PTY_MARKER}\\n'`], {
      name: "dumb", cols: 80, rows: 24, cwd: root, env: runtimeChildEnv(),
    });
    // The command is a fixed, shell-builtin printf with no descendants. Kill
    // only this owned PTY on deadline and await its exit before settling.
    const deadline = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, 5_000);
    const data = child.onData((chunk) => {
      output = (output + chunk).slice(-4096);
    });
    const exit = child.onExit(({ exitCode, signal }) => {
      clearTimeout(deadline);
      data.dispose();
      exit.dispose();
      if (timedOut || exitCode !== 0 || signal || output.trim() !== PTY_MARKER) {
        reject(new Error("CCC_RUNTIME_PTY_FAILED: owned shell did not exit with its marker"));
      } else {
        resolve({ marker: PTY_MARKER, exitCode, pid: child.pid });
      }
    });
  });
}

async function probeNativeRuntime() {
  // Read the exact current production adapter/discovery sources using the
  // installed TS loader rather than trusting potentially stale dist bytes.
  const { tsImport } = await import("tsx/esm/api");
  const { DatabaseSync } = await tsImport("../packages/core/src/sqlite-adapter.ts", import.meta.url);
  const { discoverCccToolchain } = await tsImport(
    "../packages/engine/src/ccc-confinement/toolchain-discovery.ts", import.meta.url,
  );
  const toolchain = await discoverCccToolchain({});
  const { stdout } = await runFile(toolchain.node.path, ["--version"], {
    cwd: root, env: runtimeChildEnv(), timeout: 5_000, maxBuffer: 4096,
  });
  const selectedNodeVersion = stdout.trim();
  assertVersion(selectedNodeVersion, NODE_VERSION, "discovered confinement Node");

  const database = new DatabaseSync(":memory:");
  try {
    database.exec("CREATE TABLE abi_smoke (value TEXT)");
    database.prepare("INSERT INTO abi_smoke (value) VALUES (?)").run("CCC_RUNTIME_SQLITE_OK");
    assert.equal(database.prepare("SELECT value FROM abi_smoke").get().value, "CCC_RUNTIME_SQLITE_OK");
  } finally {
    database.close();
  }

  const koffi = engineRequire("koffi");
  const native = koffi.load(null);
  try {
    assert.equal(native.func("int getpid(void)")(), process.pid);
  } finally {
    native.unload();
  }
  const pty = await probePty();
  return {
    selectedNode: { path: toolchain.node.path, version: selectedNodeVersion },
    sqlite: { adapter: "packages/core/src/sqlite-adapter.ts", database: ":memory:", roundTrip: true },
    koffi: { version: koffi.version, nativeGetpid: true },
    pty,
    confinementProof: "separate: confined-shell.test.ts + toolchain-discovery.test.ts + compat.test.ts",
  };
}

/** Version probes are seams for refusal tests; the CLI always uses actual runtime facts. */
export async function runRuntimeSmoke({
  nodeVersion = process.version,
  getPnpmVersion = readPnpmVersion,
  nativeProbe = probeNativeRuntime,
} = {}) {
  assertVersion(nodeVersion, NODE_VERSION, "Node");
  const pnpmVersion = await getPnpmVersion();
  assertVersion(pnpmVersion, PNPM_VERSION, "pnpm");
  const probes = await nativeProbe();
  return { schema: "ccc-planning.runtime-smoke.v1", nodeVersion, pnpmVersion, ...probes };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  runRuntimeSmoke().then(
    (result) => console.log(JSON.stringify(result, null, 2)),
    () => {
      // Native loader errors can include arbitrary environment or user paths.
      // Keep diagnostics bounded; the test runner retains the local failure.
      console.error("CCC_RUNTIME_SMOKE_FAILED: run the focused runtime smoke test for details");
      process.exitCode = 1;
    },
  );
}
