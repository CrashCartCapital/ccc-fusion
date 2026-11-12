/**
 * FNXC:PgTestDbLeak 2026-11-12:
 * Process-wide registry of per-test PostgreSQL databases that have been (or are
 * being) created and have not yet been dropped.
 *
 * Why this exists: a 2026-11-11 storage audit found ~830 leaked `fusion_*`,
 * `fusion_rel_*`, `rt_lifecycle_*` test databases (7.9 GB). The per-test
 * `teardown()` / `cleanup()` hooks only run when the test gets to call them.
 * They are skipped when (a) a vitest test or hook times out while the fixture
 * is still being created (the late `h = await create(...)` assignment lands
 * after `afterEach` already saw `h === null`), (b) fixture setup throws after
 * `CREATE DATABASE` but before the handle is returned, or (c) an earlier
 * cleanup step throws before the drop is reached. Fixtures register the
 * database here BEFORE issuing `CREATE DATABASE`, unregister it after a
 * successful drop, and `vitest-setup.ts` drops whatever is still registered in
 * a file-level `afterAll`.
 *
 * This module is deliberately dependency-free (no `postgres`, no `vitest`) so
 * `vitest-setup.ts` can import it statically in every package's workers. The
 * state lives on `globalThis` so duplicate module instances inside one worker
 * (relative import vs. `@fusion/core` alias) still share one registry. The
 * PostgreSQL-backed drop/sweep logic is in `pg-test-db-cleanup.ts`, loaded
 * lazily and only when something is actually registered.
 */

const REGISTRY_KEY = Symbol.for("fusion.pgTestDbRegistry.v1");

interface RegistryState {
  /** database name -> base URL (no database path) of the server it lives on */
  readonly live: Map<string, string>;
  /** fixture creations that have started and not yet settled */
  readonly inflight: Set<Promise<unknown>>;
}

function state(): RegistryState {
  const holder = globalThis as unknown as Record<symbol, RegistryState | undefined>;
  let current = holder[REGISTRY_KEY];
  if (!current) {
    current = { live: new Map(), inflight: new Set() };
    holder[REGISTRY_KEY] = current;
  }
  return current;
}

/** Record `dbName` as owned by this process. Call before `CREATE DATABASE`. */
export function registerTestDatabase(dbName: string, baseUrl: string): void {
  state().live.set(dbName, baseUrl);
}

/** Forget `dbName`. Call only after the database was actually dropped. */
export function unregisterTestDatabase(dbName: string): void {
  state().live.delete(dbName);
}

/**
 * Track a fixture creation so the file-level sweep can wait for one that
 * outlived its test's timeout instead of dropping the database underneath it
 * (and then having the late `CREATE DATABASE` re-leak). Returns `creation`
 * unchanged.
 */
export function trackTestDatabaseCreation<T>(creation: Promise<T>): Promise<T> {
  const { inflight } = state();
  inflight.add(creation);
  const settle = (): void => {
    inflight.delete(creation);
  };
  creation.then(settle, settle);
  return creation;
}

/** True when this process still owns databases or has creations in flight. */
export function hasPendingTestDatabases(): boolean {
  const { live, inflight } = state();
  return live.size > 0 || inflight.size > 0;
}

/** Snapshot of the databases this process still owns. */
export function listRegisteredTestDatabases(): ReadonlyArray<{ dbName: string; baseUrl: string }> {
  return [...state().live].map(([dbName, baseUrl]) => ({ dbName, baseUrl }));
}

/** Settles when every creation in flight right now has settled (never rejects). */
export function waitForTestDatabaseCreations(): Promise<void> {
  return Promise.allSettled([...state().inflight]).then(() => undefined);
}
