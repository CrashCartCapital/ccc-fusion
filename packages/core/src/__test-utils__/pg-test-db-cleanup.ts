/**
 * FNXC:PgTestDbLeak 2026-11-12:
 * PostgreSQL-backed halves of the per-test database leak guard. The in-process
 * registry (`pg-test-db-registry.ts`) records which databases a worker owns;
 * this module drops them and sweeps databases that an earlier, killed run left
 * behind.
 *
 * Three independent mechanisms, from most to least precise:
 *
 *   1. `dropRegisteredTestDatabases()` - file-level `afterAll` (vitest-setup.ts).
 *      Drops every database this worker created and never dropped, after
 *      waiting for creations that outlived a vitest timeout. Covers failures,
 *      timeouts and forgotten teardown, but not a killed process.
 *
 *   2. `sweepStaleTestDatabases()` - vitest main process, start of run. Drops
 *      databases carrying this harness's ownership marker (a database COMMENT
 *      written at creation) that are older than 24h and have no sessions.
 *      Covers killed runs (Ctrl-C, SIGKILL, OOM). It never matches by name: the
 *      marker is the identity, so a non-test database cannot be matched, and
 *      the age + no-session rule keeps it safe on a shared server where the
 *      owning pid lives on another host. The drop is deliberately NOT `FORCE`,
 *      so PostgreSQL itself refuses if a session raced in.
 *
 *   3. `dropFinishedRunTemplates()` - vitest main process, end of run. Drops the
 *      run-shared golden schema template and the per-module templates whose
 *      owner pid has exited. Before this, templates survived until the NEXT
 *      run's start-of-run dead-pid sweep, so every completed run left two
 *      `fusion_schema_template_*` databases behind.
 */

import postgres from "postgres";
import { PG_TEST_URL_BASE } from "./pg-test-availability.js";
import {
  listRegisteredTestDatabases,
  unregisterTestDatabase,
  waitForTestDatabaseCreations,
} from "./pg-test-db-registry.js";

/** Prefix of the database COMMENT that marks a database as created by this harness. */
export const TEST_DB_MARKER_PREFIX = "fusion-pg-test:v1";

/** Databases older than this (per their marker) are eligible for the stale sweep. */
export const STALE_TEST_DB_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** Name prefix of the per-run golden and per-module schema templates. */
export const SCHEMA_TEMPLATE_PREFIX = "fusion_schema_template";

/** Extract the pid embedded in a template DB name, or null if it doesn't match. */
export function parseTemplatePid(dbName: string): number | null {
  const match = new RegExp(`^${SCHEMA_TEMPLATE_PREFIX}_(\\d+)(?:_[a-z0-9]+)?$`).exec(dbName);
  if (!match) return null;
  const pid = Number.parseInt(match[1], 10);
  return Number.isFinite(pid) ? pid : null;
}

/**
 * FNXC:PgTestTemplateDb 2026-07-16-17:40:
 * A template left behind by a crashed/finished process is only reclaimable if
 * its owning pid is gone. `process.kill(pid, 0)` probes liveness without
 * signalling: ESRCH => dead (sweepable); EPERM => alive under another user
 * (keep). Treat any non-ESRCH error as alive so we never drop a live template.
 */
export function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

function defaultBaseUrl(): string {
  const fromEnv = process.env.FUSION_PG_TEST_URL_BASE?.trim();
  return fromEnv ? fromEnv : PG_TEST_URL_BASE;
}

/** `COMMENT ON DATABASE` statement that stamps `dbName` as harness-owned right now. */
export function testDatabaseMarkerSql(dbName: string, now: Date = new Date()): string {
  const marker = `${TEST_DB_MARKER_PREFIX} created=${now.toISOString()} pid=${process.pid}`;
  return `COMMENT ON DATABASE ${quoteIdent(dbName)} IS '${marker.replace(/'/g, "''")}'`;
}

/** Parse the creation time out of a marker comment; null when it isn't one of ours. */
export function parseTestDatabaseMarker(comment: string | null | undefined): { createdMs: number } | null {
  if (!comment || !comment.startsWith(`${TEST_DB_MARKER_PREFIX} `)) return null;
  const match = /\bcreated=(\d{4}-\d{2}-\d{2}T[0-9:.]+Z)\b/.exec(comment);
  if (!match) return null;
  const createdMs = Date.parse(match[1]);
  return Number.isFinite(createdMs) ? { createdMs } : null;
}

async function withMaintenance<T>(
  baseUrl: string,
  fn: (client: ReturnType<typeof postgres>) => Promise<T>,
): Promise<T> {
  const maintUrl = new URL(baseUrl);
  maintUrl.pathname = "/postgres";
  const client = postgres(maintUrl.toString(), {
    max: 1,
    prepare: false,
    connect_timeout: 10,
    onnotice: () => {},
    // Server-side bound so a stuck catalog lock cannot hang a worker's afterAll.
    connection: { statement_timeout: 20_000 },
  });
  try {
    return await fn(client);
  } finally {
    await client.end({ timeout: 5 }).catch(() => {});
  }
}

/**
 * Terminate any sessions attached to `dbName`, then `DROP ... WITH (FORCE)`,
 * retrying the short "being accessed by other users" window. Idempotent
 * (`IF EXISTS`), so it is safe to call for a database that is already gone.
 */
export async function dropTestDatabase(dbName: string, baseUrl: string = defaultBaseUrl(), maxAttempts = 5): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await withMaintenance(baseUrl, async (client) => {
        await client`
          SELECT pg_terminate_backend(pid)
          FROM pg_stat_activity
          WHERE datname = ${dbName} AND pid <> pg_backend_pid()
        `;
        await client.unsafe(`DROP DATABASE IF EXISTS ${quoteIdent(dbName)} WITH (FORCE)`);
      });
      return;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/being accessed by other users/i.test(message) || attempt >= maxAttempts) throw error;
      await new Promise((resolve) => setTimeout(resolve, 25 * attempt));
    }
  }
}

/** Resolves when `work` settles or after `ms`, whichever is first. Never rejects. */
async function settleWithin(work: Promise<unknown>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    work.catch(() => {}),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, Math.max(0, ms));
    }),
  ]);
  if (timer) clearTimeout(timer);
}

/**
 * Default time budget for {@link dropRegisteredTestDatabases}. It runs inside a
 * vitest `afterAll`, whose `hookTimeout` is 10s unless a package raises it, and
 * a hook that times out is itself a reported failure, so stay well inside it.
 */
export const DROP_REGISTERED_BUDGET_MS = 8_000;

/**
 * Drop every database this process still owns, concurrently, inside one time
 * budget. First waits (at most half the budget) for creations that outlived a
 * vitest timeout so the drop does not run before their `CREATE DATABASE`. A
 * creation slower than that can still land afterwards; its database carries the
 * ownership marker, so the stale sweep reclaims it on a later run. Returns the
 * names still not dropped; never throws.
 */
export async function dropRegisteredTestDatabases(
  options: { readonly budgetMs?: number } = {},
): Promise<string[]> {
  const budgetMs = options.budgetMs ?? DROP_REGISTERED_BUDGET_MS;
  const deadline = Date.now() + budgetMs;

  await settleWithin(waitForTestDatabaseCreations(), budgetMs / 2);

  await settleWithin(
    Promise.all(
      listRegisteredTestDatabases().map(async ({ dbName, baseUrl }) => {
        try {
          await dropTestDatabase(dbName, baseUrl);
          unregisterTestDatabase(dbName);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.warn(`[pg-test-db-cleanup] could not drop leaked test database ${dbName}: ${message.split("\n")[0]}`);
        }
      }),
    ),
    deadline - Date.now(),
  );

  return listRegisteredTestDatabases().map((entry) => entry.dbName);
}

/**
 * Drop harness-marked databases older than `maxAgeMs` that have no sessions.
 * Safe by construction: identity is the creation-time marker COMMENT, and the
 * drop is not `FORCE`. Returns the dropped names; never throws.
 */
export async function sweepStaleTestDatabases(
  options: { readonly baseUrl?: string; readonly maxAgeMs?: number; readonly nowMs?: number } = {},
): Promise<string[]> {
  const baseUrl = options.baseUrl ?? defaultBaseUrl();
  const maxAgeMs = options.maxAgeMs ?? STALE_TEST_DB_MAX_AGE_MS;
  const nowMs = options.nowMs ?? Date.now();
  const dropped: string[] = [];
  try {
    await withMaintenance(baseUrl, async (client) => {
      const rows = await client<{ datname: string; comment: string | null }[]>`
        SELECT d.datname, shobj_description(d.oid, 'pg_database') AS comment
        FROM pg_database d
        WHERE NOT d.datistemplate
          AND shobj_description(d.oid, 'pg_database') LIKE ${`${TEST_DB_MARKER_PREFIX} %`}
      `;
      for (const row of rows) {
        const marker = parseTestDatabaseMarker(row.comment);
        if (!marker || nowMs - marker.createdMs < maxAgeMs) continue;
        const sessions = await client<{ n: number }[]>`
          SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = ${row.datname}
        `;
        if ((sessions[0]?.n ?? 0) > 0) continue;
        try {
          // No FORCE: PostgreSQL refuses if any session attached since the check.
          await client.unsafe(`DROP DATABASE IF EXISTS ${quoteIdent(row.datname)}`);
          dropped.push(row.datname);
        } catch {
          // Raced with a new session or lost a catalog lock; leave it for the next sweep.
        }
      }
    });
  } catch {
    // Best effort: an unreachable server or missing privilege must not fail a test run.
  }
  return dropped;
}

/**
 * End-of-run template cleanup, for the vitest MAIN process. Drops the run's
 * golden template (named with `ownerPid`, the main pid) and any per-module
 * template whose owner pid has exited; templates owned by a live sibling run
 * are kept. Returns the dropped names; never throws.
 */
export async function dropFinishedRunTemplates(
  options: { readonly baseUrl?: string; readonly ownerPid: number },
): Promise<string[]> {
  const baseUrl = options.baseUrl ?? defaultBaseUrl();
  const dropped: string[] = [];
  try {
    await withMaintenance(baseUrl, async (client) => {
      const rows = await client<{ datname: string }[]>`
        SELECT datname FROM pg_database WHERE datname LIKE ${`${SCHEMA_TEMPLATE_PREFIX}\\_%`}
      `;
      for (const row of rows) {
        const pid = parseTemplatePid(row.datname);
        if (pid === null) continue;
        if (pid !== options.ownerPid && isPidAlive(pid)) continue;
        try {
          await client.unsafe(`DROP DATABASE IF EXISTS ${quoteIdent(row.datname)} WITH (FORCE)`);
          dropped.push(row.datname);
        } catch {
          // Next run's start-of-run dead-pid sweep reclaims it.
        }
      }
    });
  } catch {
    // Best effort.
  }
  return dropped;
}
