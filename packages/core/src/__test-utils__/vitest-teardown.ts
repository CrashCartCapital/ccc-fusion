/**
 * Vitest globalSetup hook.
 *
 * We publish a per-invocation worker-root env var. Teardown removes that private
 * root after the project finishes so workspace isolation checks do not report
 * the run-local worker/home directories as leaks.
 */

import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  FUSION_PG_TEST_AVAILABLE_ENV,
  isPgTestAvailable,
  PG_TEST_URL_BASE,
} from "./pg-test-availability.js";

export const WORKER_ROOT_OWNER_FILE = ".fusion-test-worker-root-owner";
const FUSION_TEST_RUN_TOKEN_ENV = "FUSION_TEST_RUN_TOKEN";
const LEGACY_TEST_HOME_PREFIX = "fn-test-home-";

let workerRootRmSync = rmSync;
let workerRootSleepMsSync = sleepMsSync;

export function __setWorkerRootRmSyncForTests(nextRmSync: typeof rmSync): void {
  workerRootRmSync = typeof nextRmSync === "function" ? nextRmSync : rmSync;
}

export function __setWorkerRootSleepMsSyncForTests(nextSleep: (ms: number) => void): void {
  workerRootSleepMsSync = typeof nextSleep === "function" ? nextSleep : sleepMsSync;
}

function sleepMsSync(ms: number): void {
  if (ms <= 0) return;
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function isEnoent(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && error.code === "ENOENT");
}

export function removeLegacyTopLevelHomeRoots(tempRoot = tmpdir()): void {
  /*
  FNXC:TestIsolation 2026-06-14-00:36:
  FN-6430 found stale top-level `fn-test-home-*` roots after CLI package-load runs; current workers create HOME under `fusion-test-workers-*`, so top-level homes are legacy leftovers that can bleed settings/cache state into nested lanes.
  Sweep only a single temp-root level by prefix during setup/teardown, never a recursive temp-tree walk.
  */
  let entries: string[] = [];
  try {
    entries = readdirSync(tempRoot);
  } catch {
    return;
  }

  for (const entry of entries) {
    if (!entry.startsWith(LEGACY_TEST_HOME_PREFIX)) continue;
    try {
      workerRootRmSync(join(tempRoot, entry), { recursive: true, force: true });
    } catch {
      // Best effort only. A future invocation will retry the bounded prefix sweep.
    }
  }
}

export function removeWorkerRootWithRetry(workerRoot: string, retries = 8, delayMs = 75): void {
  /*
  FNXC:TestIsolation 2026-06-17-19:02:
  Broad core/package runs can finish workers while macOS still drains redirected temp files or SQLite WAL handles under `fusion-test-workers-*`.
  Keep teardown bounded but long enough to absorb transient ENOTEMPTY/EBUSY cleanup races rather than leaking a per-invocation worker root.
  */
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      workerRootRmSync(workerRoot, { recursive: true, force: true });
      return;
    } catch (error) {
      if (isEnoent(error)) return;
      lastError = error;
      if (attempt < retries) {
        workerRootSleepMsSync(delayMs);
      }
    }
  }

  const message = lastError instanceof Error ? lastError.message : String(lastError);
  console.warn(`[vitest-teardown] failed to remove worker root ${workerRoot} after ${retries} attempts: ${message}`);
}

export function publishPgTestAvailability(
  env: NodeJS.ProcessEnv = process.env,
  probe: () => boolean = () =>
    isPgTestAvailable(
      env.FUSION_PG_TEST_URL_BASE ?? PG_TEST_URL_BASE,
      env.PATH ?? "",
    ),
): boolean {
  const explicitlySkipped = env.FUSION_PG_TEST_SKIP === "1";
  const explicitlyConfigured =
    typeof env.FUSION_PG_TEST_URL_BASE === "string" &&
    env.FUSION_PG_TEST_URL_BASE.trim().length > 0;
  const available = !explicitlySkipped && probe();

  env[FUSION_PG_TEST_AVAILABLE_ENV] = available ? "1" : "0";
  if (available) return true;

  if (explicitlyConfigured && !explicitlySkipped) {
    throw new Error(
      "[vitest-teardown] PostgreSQL was explicitly configured but did not become ready after bounded retries; refusing to skip required PostgreSQL coverage.",
    );
  }

  env.FUSION_PG_TEST_SKIP = "1";
  return false;
}

/** Upper bound on the PostgreSQL leak sweeps so they can never stall a run's start or exit. */
const PG_LEAK_SWEEP_BUDGET_MS = 10_000;

/**
 * FNXC:PgTestDbLeak 2026-11-12:
 * The PostgreSQL leak sweeps belong to the vitest MAIN process only. Vitest sets
 * VITEST_WORKER_ID / VITEST_POOL_ID in every worker, so a test that calls
 * `setup()` directly from inside a worker (vitest-teardown-worker-root-cleanup)
 * stays hermetic and, crucially, can never drop a template that a sibling test
 * in the same worker is using (the teardown treats `process.pid` as the run
 * owner). `FUSION_PG_TEST_STALE_SWEEP=0` turns the sweeps off entirely.
 */
export function shouldRunPgLeakSweeps(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.FUSION_PG_TEST_STALE_SWEEP === "0") return false;
  if (env.VITEST_WORKER_ID !== undefined || env.VITEST_POOL_ID !== undefined) return false;
  return env[FUSION_PG_TEST_AVAILABLE_ENV] === "1";
}

async function withinBudget(work: Promise<unknown>, budgetMs: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    work.catch(() => {}),
    new Promise<void>((resolveBudget) => {
      timer = setTimeout(resolveBudget, budgetMs);
      timer.unref?.();
    }),
  ]);
  if (timer) clearTimeout(timer);
}

export default function setup(): () => Promise<void> {
  removeLegacyTopLevelHomeRoots();
  /*
  FNXC:PgTestGuard 2026-07-28:
  Decide PostgreSQL availability once in Vitest's main process, before workers
  start. Older PG suites still honor FUSION_PG_TEST_SKIP directly; publishing
  the canonical result here prevents those suites from bypassing the shared
  harness when localhost:5432 is an unusable SSH tunnel.
  */
  publishPgTestAvailability();
  // Use a fresh root for each Vitest invocation. A static shared root makes the
  // setup-time redirect sweep proportional to stale directories left by every
  // prior interrupted run.
  const workerRoot = resolve(mkdtempSync(join(tmpdir(), "fusion-test-workers-")));
  try {
    const runToken = process.env[FUSION_TEST_RUN_TOKEN_ENV];
    const tokenLine = runToken && runToken.trim().length > 0 ? `runToken=${runToken}\n` : "";
    writeFileSync(join(workerRoot, WORKER_ROOT_OWNER_FILE), `${process.pid}\n${tokenLine}`);
  } catch {
    // Best effort only. The marker protects active roots from external orphan
    // pruning; FN-6396 adds the runner token so stale pid reuse cannot keep an
    // orphaned root alive. Teardown still owns this root by absolute path.
  }
  process.env.FUSION_TEST_WORKER_ROOT = workerRoot;
  /*
  FNXC:PgTestTemplateDb 2026-07-19-17:20:
  Publish the vitest MAIN-process pid so every fork resolves the SAME run-shared
  "golden" PostgreSQL schema template (see pg-test-harness.ts). Forks inherit
  this env at spawn (globalSetup runs before workers start), and the pid segment
  keeps the existing dead-pid template sweep able to reclaim the golden once this
  run's main process exits.
  */
  process.env.FUSION_PG_TEMPLATE_OWNER_PID = String(process.pid);

  /*
  FNXC:PgTestDbLeak 2026-11-12:
  Start-of-run safety net: drop harness-marked test databases older than 24h
  with no sessions (left by runs that were killed before their file-level
  afterAll could run). Fire-and-forget here, awaited (bounded) in teardown, so
  it never delays the first test. See pg-test-db-cleanup.ts for why this is
  marker + age based rather than name based.
  */
  const runPgLeakSweeps = shouldRunPgLeakSweeps();
  const staleSweep: Promise<unknown> = runPgLeakSweeps
    ? import("./pg-test-db-cleanup.js").then((cleanup) => cleanup.sweepStaleTestDatabases())
    : Promise.resolve();
  staleSweep.catch(() => {});
  const mainPid = process.pid;

  return async function teardown() {
    if (runPgLeakSweeps) {
      /*
      End-of-run: every worker has finished, so the run's golden template and
      any per-module template whose pid has exited are garbage. Previously they
      survived until the NEXT run's start-of-run dead-pid sweep.
      */
      await withinBudget(
        staleSweep.then(() => import("./pg-test-db-cleanup.js")).then((cleanup) =>
          cleanup.dropFinishedRunTemplates({ ownerPid: mainPid }),
        ),
        PG_LEAK_SWEEP_BUDGET_MS,
      );
    }
    try {
      process.chdir(tmpdir());
    } catch {
      // Ignore — cleanup below is best-effort and uses an absolute path.
    }
    /*
    FNXC:TestIsolation 2026-07-14-21:40:
    Prefer injectable in-process removeWorkerRootWithRetry so unit tests can assert EBUSY/ENOTEMPTY retry semantics via __setWorkerRootRmSyncForTests.
    Dashboard hang root causes were open SSE/undici handles (fixed via __resetSseBus + quarantines), not rmSync itself — restore sync cleanup for deterministic isolation and test hooks.
    */
    removeWorkerRootWithRetry(workerRoot);
    removeLegacyTopLevelHomeRoots();
  };
}
