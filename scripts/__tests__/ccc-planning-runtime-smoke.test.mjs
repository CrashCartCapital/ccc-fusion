import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath, URL } from "node:url";
import test from "node:test";
import { runRuntimeSmoke, runtimeChildEnv } from "../ccc-planning-runtime-smoke.mjs";

const root = new URL("../../", import.meta.url);
const engineRequire = createRequire(new URL("packages/engine/package.json", root));

test("Phase 1 project runtime pins match the smoke contract", async () => {
  const manifest = JSON.parse(await readFile(new URL("package.json", root), "utf8"));
  assert.equal(manifest.engines?.node, "24.16.0");
  assert.equal(manifest.packageManager, "pnpm@10.33.0");
  assert.equal((await readFile(new URL(".node-version", root), "utf8")).trim(), "24.16.0");
});

/* FNXC:CccPlanningRuntime 2026-10-16-12:00:
 * Locked PRD Phase 1 requires a real installed native call and aligned Node
 * declarations, rather than a module-presence assertion or changed resolution.
 */
test("Phase 1 installed koffi invokes native getpid", () => {
  const koffi = engineRequire("koffi");
  const library = koffi.load(null);
  try {
    assert.equal(library.func("int getpid(void)")(), process.pid);
  } finally {
    library.unload();
  }
});

test("Phase 1 all package Node declarations match the existing override", async () => {
  const packages = await readdir(new URL("packages/", root), { withFileTypes: true });
  let checked = 0;
  for (const entry of packages.filter((candidate) => candidate.isDirectory())) {
    let manifest;
    try {
      manifest = JSON.parse(await readFile(new URL(`packages/${entry.name}/package.json`, root), "utf8"));
    } catch (error) {
      if (error.code === "ENOENT") continue;
      throw error;
    }
    for (const section of ["dependencies", "devDependencies", "peerDependencies"]) {
      if (!manifest[section]?.["@types/node"]) continue;
      assert.equal(manifest[section]["@types/node"], "^25.5.2", `${entry.name}/${section}`);
      checked += 1;
    }
  }
  assert.ok(checked >= 10, `Only ${checked} declarations inspected at ${fileURLToPath(root)}`);
});

test("Phase 1 wrong Node refuses before pnpm, files or PTY probes", async () => {
  let effects = 0;
  await assert.rejects(runRuntimeSmoke({
    nodeVersion: "v25.0.0",
    getPnpmVersion: async () => { effects += 1; return "10.33.0"; },
    nativeProbe: async () => { effects += 1; },
  }), /CCC_RUNTIME_VERSION_MISMATCH: Node requires v24\.16\.0/);
  assert.equal(effects, 0);
});

test("Phase 1 wrong pnpm refuses before files or PTY probes", async () => {
  let nativeEffects = 0;
  await assert.rejects(runRuntimeSmoke({
    getPnpmVersion: async () => "11.23.0",
    nativeProbe: async () => { nativeEffects += 1; },
  }), /CCC_RUNTIME_VERSION_MISMATCH: pnpm requires 10\.33\.0/);
  assert.equal(nativeEffects, 0);
});

test("Phase 1 child environment drops credentials and runtime injection", () => {
  const before = process.env.OPENAI_API_KEY;
  const options = process.env.NODE_OPTIONS;
  try {
    process.env.OPENAI_API_KEY = "runtime-smoke-canary";
    process.env.NODE_OPTIONS = "--require /injected.cjs";
    const environment = runtimeChildEnv();
    assert.deepEqual(Object.keys(environment).sort(), ["LANG", "PATH", "TERM"]);
    assert.equal(environment.OPENAI_API_KEY, undefined);
    assert.equal(environment.NODE_OPTIONS, undefined);
  } finally {
    if (before === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = before;
    if (options === undefined) delete process.env.NODE_OPTIONS;
    else process.env.NODE_OPTIONS = options;
  }
});

test("Phase 1 real runtime smoke proves sqlite, native PTY, koffi and discovered Node", async () => {
  const result = await runRuntimeSmoke();
  assert.equal(result.nodeVersion, "v24.16.0");
  assert.equal(result.pnpmVersion, "10.33.0");
  assert.equal(result.selectedNode.version, result.nodeVersion);
  assert.ok(result.selectedNode.path.startsWith("/"));
  assert.deepEqual(result.sqlite, {
    adapter: "packages/core/src/sqlite-adapter.ts", database: ":memory:", roundTrip: true,
  });
  assert.deepEqual(result.koffi, { version: "3.3.3", nativeGetpid: true });
  assert.equal(result.pty.marker, "CCC_RUNTIME_PTY_OK");
  assert.equal(result.pty.exitCode, 0);
  assert.ok(result.pty.pid > 0);
  assert.throws(() => process.kill(result.pty.pid, 0), { code: "ESRCH" });
});
