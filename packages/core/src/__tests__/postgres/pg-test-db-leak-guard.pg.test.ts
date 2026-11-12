/**
 * FNXC:PgTestDbLeak 2026-11-12:
 * Regression tests for the per-test PostgreSQL database leak guard
 * (pg-test-db-registry.ts / pg-test-db-cleanup.ts / the afterAll in
 * vitest-setup.ts). A 2026-11-11 audit found ~830 leaked test databases; these
 * tests pin each way a fixture used to leave one behind.
 *
 * Every database this file creates is named `leakguard_<pid>_<rand>_*` and is
 * dropped again in afterAll, so the file itself leaves nothing behind.
 */

import { rm } from "node:fs/promises";
import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";
import {
  createTaskStoreForTest,
  PG_AVAILABLE,
  PG_TEST_URL_BASE,
} from "../../__test-utils__/pg-test-harness.js";
import {
  dropRegisteredTestDatabases,
  parseTestDatabaseMarker,
  STALE_TEST_DB_MAX_AGE_MS,
  sweepStaleTestDatabases,
  testDatabaseMarkerSql,
} from "../../__test-utils__/pg-test-db-cleanup.js";
import { listRegisteredTestDatabases } from "../../__test-utils__/pg-test-db-registry.js";
import { shouldRunPgLeakSweeps } from "../../__test-utils__/vitest-teardown.js";

const pgDescribe = PG_AVAILABLE ? describe : describe.skip;

const RUN = `leakguard_${process.pid}_${Math.random().toString(36).slice(2, 7)}`;

async function withAdmin<T>(fn: (sql: ReturnType<typeof postgres>) => Promise<T>): Promise<T> {
  const url = new URL(PG_TEST_URL_BASE);
  url.pathname = "/postgres";
  const sql = postgres(url.toString(), { max: 1, prepare: false, onnotice: () => {} });
  try {
    return await fn(sql);
  } finally {
    await sql.end({ timeout: 5 }).catch(() => {});
  }
}

async function databasesLike(prefix: string): Promise<string[]> {
  return withAdmin(async (sql) => {
    const rows = await sql<{ datname: string }[]>`
      SELECT datname FROM pg_database WHERE datname LIKE ${`${prefix}%`} ORDER BY 1
    `;
    return rows.map((row) => row.datname);
  });
}

function registeredLike(prefix: string): string[] {
  return listRegisteredTestDatabases()
    .map((entry) => entry.dbName)
    .filter((name) => name.startsWith(prefix));
}

describe("test database ownership marker", () => {
  it("round-trips the creation time and rejects anything that is not ours", () => {
    const created = new Date("2026-11-10T01:02:03.456Z");
    const sql = testDatabaseMarkerSql("some_db", created);
    expect(sql).toContain('COMMENT ON DATABASE "some_db" IS');
    const comment = /IS '(.*)'$/.exec(sql)?.[1];
    expect(parseTestDatabaseMarker(comment)).toEqual({ createdMs: created.getTime() });

    expect(parseTestDatabaseMarker(null)).toBeNull();
    expect(parseTestDatabaseMarker("production database")).toBeNull();
    expect(parseTestDatabaseMarker("fusion-pg-test:v1 created=not-a-date")).toBeNull();
    // Right words, wrong prefix: must not be treated as a marker.
    expect(parseTestDatabaseMarker("my fusion-pg-test:v1 created=2026-11-10T01:02:03.456Z")).toBeNull();
  });

  it("escapes quotes in the database identifier", () => {
    expect(testDatabaseMarkerSql('we"ird', new Date(0))).toContain('"we""ird"');
  });
});

describe("PostgreSQL leak sweeps are main-process only", () => {
  it("never runs inside a vitest worker, when disabled, or when PostgreSQL is unavailable", () => {
    const base = { FUSION_PG_TEST_AVAILABLE: "1" } as NodeJS.ProcessEnv;
    expect(shouldRunPgLeakSweeps(base)).toBe(true);
    expect(shouldRunPgLeakSweeps({ ...base, VITEST_WORKER_ID: "1" })).toBe(false);
    expect(shouldRunPgLeakSweeps({ ...base, VITEST_POOL_ID: "1" })).toBe(false);
    expect(shouldRunPgLeakSweeps({ ...base, FUSION_PG_TEST_STALE_SWEEP: "0" })).toBe(false);
    expect(shouldRunPgLeakSweeps({ FUSION_PG_TEST_AVAILABLE: "0" } as NodeJS.ProcessEnv)).toBe(false);
    expect(shouldRunPgLeakSweeps({} as NodeJS.ProcessEnv)).toBe(false);
  });
});

pgDescribe("per-test database leak guard (PostgreSQL)", () => {
  afterAll(async () => {
    // Belt and braces: whatever a failing assertion left behind.
    const leftovers = await databasesLike(RUN);
    await withAdmin(async (sql) => {
      for (const name of leftovers) {
        await sql.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      }
    });
  });

  it("drops the database when fixture setup fails after CREATE DATABASE", async () => {
    const prefix = `${RUN}_fault`;
    await expect(
      createTaskStoreForTest({ prefix, copyFromGolden: true, setupFault: "after-create" }),
    ).rejects.toThrow(/injected test setup failure/);

    expect(await databasesLike(prefix)).toEqual([]);
    expect(registeredLike(prefix)).toEqual([]);
  });

  it("drops a database whose teardown never ran", async () => {
    const prefix = `${RUN}_orphan`;
    const h = await createTaskStoreForTest({ prefix, copyFromGolden: true });
    expect(await databasesLike(prefix)).toEqual([h.dbName]);
    expect(registeredLike(prefix)).toEqual([h.dbName]);

    const failed = await dropRegisteredTestDatabases();

    expect(failed).toEqual([]);
    expect(await databasesLike(prefix)).toEqual([]);
    expect(registeredLike(prefix)).toEqual([]);
    await rm(h.rootDir, { recursive: true, force: true });
  });

  it("waits for a creation that outlived its test, then drops it", async () => {
    const prefix = `${RUN}_late`;
    // Not awaited: models a test that timed out while the fixture was still being built.
    const pending = createTaskStoreForTest({ prefix, copyFromGolden: true });
    expect(registeredLike(prefix)).toHaveLength(1);

    const failed = await dropRegisteredTestDatabases();

    expect(failed).toEqual([]);
    const h = await pending;
    expect(await databasesLike(prefix)).toEqual([]);
    expect(registeredLike(prefix)).toEqual([]);
    await rm(h.rootDir, { recursive: true, force: true });
  });

  it("unregisters on a normal teardown", async () => {
    const prefix = `${RUN}_normal`;
    const h = await createTaskStoreForTest({ prefix, copyFromGolden: true });
    expect(registeredLike(prefix)).toEqual([h.dbName]);

    await h.teardown();

    expect(await databasesLike(prefix)).toEqual([]);
    expect(registeredLike(prefix)).toEqual([]);
  });

  it("stale sweep drops only old, marked, session-free databases", async () => {
    const oldAt = new Date(Date.now() - STALE_TEST_DB_MAX_AGE_MS - 60 * 60 * 1000);
    const names = {
      old: `${RUN}_sw_old`,
      young: `${RUN}_sw_young`,
      unmarked: `${RUN}_sw_unmarked`,
      busy: `${RUN}_sw_busy`,
    };
    await withAdmin(async (sql) => {
      for (const name of Object.values(names)) {
        await sql.unsafe(`CREATE DATABASE "${name}"`);
      }
      await sql.unsafe(testDatabaseMarkerSql(names.old, oldAt));
      await sql.unsafe(testDatabaseMarkerSql(names.young, new Date()));
      // `unmarked` has the same name shape but no marker, so it is not ours to drop.
      await sql.unsafe(testDatabaseMarkerSql(names.busy, oldAt));
    });

    const busyUrl = new URL(PG_TEST_URL_BASE);
    busyUrl.pathname = `/${names.busy}`;
    const busy = postgres(busyUrl.toString(), { max: 1, prepare: false, onnotice: () => {} });
    try {
      await busy`SELECT 1`;

      const dropped = await sweepStaleTestDatabases();

      expect(dropped).toContain(names.old);
      expect(dropped).not.toContain(names.young);
      expect(dropped).not.toContain(names.unmarked);
      expect(dropped).not.toContain(names.busy);
      expect(await databasesLike(`${RUN}_sw_`)).toEqual(
        [names.busy, names.unmarked, names.young].sort(),
      );
    } finally {
      await busy.end({ timeout: 5 }).catch(() => {});
    }
  });
});
