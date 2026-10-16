import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const offline = vi.hoisted(() => ({
  psql: vi.fn(() => ({ status: 0, error: undefined })),
  spawn: vi.fn(() => { throw new Error("offline supervisor boundary reached"); }),
  postgres: vi.fn(() => { throw new Error("offline database client boundary reached"); }),
  connections: vi.fn(() => { throw new Error("offline connection pool boundary reached"); }),
}));

// All process/database seams are intercepted before importing any PG helper.
// No test in this file starts PostgreSQL or reaches a real client or psql.
vi.mock("node:child_process", async (importOriginal) => ({
  ...await importOriginal<typeof import("node:child_process")>(),
  spawnSync: offline.psql,
  spawn: offline.spawn,
}));
vi.mock("node:fs", async (importOriginal) => ({
  ...await importOriginal<typeof import("node:fs")>(),
  accessSync: vi.fn(),
}));
vi.mock("postgres", () => ({ default: offline.postgres }));
vi.mock("../../postgres/connection.js", () => ({
  createConnectionSetFromUrl: offline.connections,
}));
vi.mock("../../postgres/schema-applier.js", () => ({ applySchemaBaseline: vi.fn() }));
vi.mock("../../postgres/data-layer.js", () => ({ createAsyncDataLayer: vi.fn() }));
vi.mock("../../store.js", () => ({ TaskStore: class {} }));

describe("PostgreSQL test target safety (offline)", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.stubEnv("FUSION_PG_TEST_URL_BASE", undefined);
    vi.stubEnv("FUSION_TEST_PG_BASE_URL", undefined);
    vi.stubEnv("FUSION_PG_TEST_BASE_URL", undefined);
    // Only these fully mocked paths may remove the outer command's skip.
    vi.stubEnv("FUSION_PG_TEST_SKIP", undefined);
    vi.stubEnv("FUSION_PG_TEST_AVAILABLE", "1");
  });

  afterEach(() => { vi.unstubAllEnvs(); });

  it("leaves a missing canonical target unavailable despite misspelled aliases", async () => {
    vi.stubEnv("FUSION_TEST_PG_BASE_URL", "postgresql://127.0.0.1:61555");
    vi.stubEnv("FUSION_PG_TEST_BASE_URL", "postgresql://127.0.0.1:61555");
    const { isPgTestAvailable } = await import("../../__test-utils__/pg-test-availability.js");

    expect(isPgTestAvailable(undefined, "offline-fake-bin")).toBe(false);
    expect(offline.psql).not.toHaveBeenCalled();
  });

  it.each([undefined, "malformed", "postgresql://localhost:5432"])(
    "does not reuse a captured availability target after canonical configuration becomes %s", async (target) => {
      vi.stubEnv("FUSION_PG_TEST_URL_BASE", "postgresql://127.0.0.1:61555");
      const { isPgTestAvailable } = await import("../../__test-utils__/pg-test-availability.js");
      vi.stubEnv("FUSION_PG_TEST_URL_BASE", target);
      expect(isPgTestAvailable(undefined, "offline-fake-bin")).toBe(false);
      expect(offline.psql).not.toHaveBeenCalled();
    },
  );

  it.each([
    "not-a-postgres-url",
    "https://127.0.0.1:61555",
    "postgresql:///postgres",
    "postgresql://localhost:5432",
    "postgresql://127.0.0.1",
    "postgresql://127.1:5432",
    "postgresql://2130706433:5432",
    "postgresql://[::1]:5432",
    "postgresql://[::ffff:127.0.0.1]:5432",
    "postgresql://localhost.:4040",
    "postgresql://127.0.0.1:61555?host=localhost&port=5432",
    "postgresql://127.0.0.1:61555/other-database",
    "postgresql://unreachable.example,127.0.0.1:5432",
    "postgresql://unreachable.example%2C127.0.0.1:5432",
    "postgresql://postgres@unreachable.example%2c127.0.0.1:5432",
    "postgresql://unreachable.example,localhost:5432",
    "postgresql://unreachable.example%2clocalhost:5432",
  ])("refuses unsafe or malformed probe target %s before invoking psql", async (target) => {
    const { probePsqlReady } = await import("../../__test-utils__/pg-test-availability.js");
    expect(probePsqlReady(target, "offline-fake-bin")).toBe(false);
    expect(offline.psql).not.toHaveBeenCalled();
  });

  it("scrubs ambient libpq routing, service and startup overrides before invoking psql", async () => {
    const overrides = [
      "PGHOSTADDR", "PGHOST", "PGPORT", "PGSERVICE", "PGSERVICEFILE",
      "PGOPTIONS", "PGDATABASE", "PGAPPNAME", "PGLOADBALANCEHOSTS",
      "PGTARGETSESSIONATTRS", "PGUNKNOWNFUTUREROUTE",
    ];
    for (const key of overrides) vi.stubEnv(key, "offline-routing-override");
    vi.stubEnv("PGPASSWORD", "offline-fake-password");
    vi.stubEnv("PGSSLMODE", "verify-full");
    vi.stubEnv("PGSSLCERT", "/offline/fake-client.crt");
    vi.stubEnv("PGSSLKEY", "/offline/fake-client.key");
    vi.stubEnv("PGSSLROOTCERT", "/offline/fake-root.crt");
    const { probePsqlReady } = await import("../../__test-utils__/pg-test-availability.js");

    expect(probePsqlReady("postgresql://ci-postgres.example:5432", "offline-fake-bin")).toBe(true);
    const call = offline.psql.mock.calls[0] as unknown as [string, string[], { env: NodeJS.ProcessEnv }];
    const env = call[2].env;
    expect(overrides.filter((key) => key in env)).toEqual([]);
    expect(env.PGPASSWORD).toBe("offline-fake-password");
    expect(env.PGSSLMODE).toBe("verify-full");
    expect(env.PGSSLCERT).toBe("/offline/fake-client.crt");
    expect(env.PGSSLKEY).toBe("/offline/fake-client.key");
    expect(env.PGSSLROOTCERT).toBe("/offline/fake-root.crt");
    expect(env.PGCONNECT_TIMEOUT).toBe("3");
  });

  it("pins an omitted URL port before postgres.js can inherit PGPORT", async () => {
    vi.stubEnv("FUSION_PG_TEST_URL_BASE", "postgresql://ci-postgres.example");
    vi.stubEnv("PGPORT", "4040");
    const h = await import("../../__test-utils__/pg-test-harness.js");
    await expect(h.createTaskStoreForTest()).rejects.toThrow("offline database client boundary reached");
    const call = offline.postgres.mock.calls[0] as unknown as [string];
    expect(new URL(call[0]).port).toBe("5432");
  });

  it.each([
    "postgresql://127.0.0.1:61555",
    "postgres://postgres:fake-password@postgres:5432",
    "postgresql://postgres@host.docker.internal:5432",
    "postgresql://postgres@ci-postgres.example:5432",
  ])("preserves explicitly named disposable or CI target %s", async (target) => {
    const { isPgTestAvailable } = await import("../../__test-utils__/pg-test-availability.js");
    expect(isPgTestAvailable(target, "offline-fake-bin")).toBe(true);
    expect(offline.psql).toHaveBeenCalledTimes(1);
    const args = offline.psql.mock.calls[0] as unknown as [string, string[]];
    expect(args[0]).toBe("psql");
    expect(new URL(args[1][2]).pathname).toBe("/postgres");
  });

  it("provisions its own gate target without probing any implicit server", async () => {
    const { ensurePgGateTarget } = await import("../../__test-utils__/pg-gate-global-setup.js");
    const server = { urlBase: "postgresql://127.0.0.1:61555", shutdown: vi.fn() };
    const env: NodeJS.ProcessEnv = {};
    const probe = vi.fn(() => true);
    const provisionEmbedded = vi.fn(async () => server);

    const result = await ensurePgGateTarget(env, { hasPsql: () => true, probe, provisionEmbedded });
    expect(result.provisioned).toBe(server);
    expect(provisionEmbedded).toHaveBeenCalledTimes(1);
    expect(probe.mock.calls).toEqual([[server.urlBase]]);
    expect(env.FUSION_PG_TEST_URL_BASE).toBe(server.urlBase);
    expect(offline.spawn).not.toHaveBeenCalled();
  });

  it.each([
    "malformed", "postgresql://localhost:5432", "postgresql://127.0.0.1:4040",
    "postgresql://unreachable.example,127.0.0.1:5432",
    "postgresql://unreachable.example%2c127.0.0.1:5432",
    "postgresql://unreachable.example,localhost:5432",
    "postgresql://unreachable.example%2clocalhost:5432",
  ])(
    "refuses an explicitly unsafe gate target %s before even an injected probe", async (target) => {
      const { ensurePgGateTarget } = await import("../../__test-utils__/pg-gate-global-setup.js");
      const probe = vi.fn(() => true);
      const provisionEmbedded = vi.fn();
      await expect(ensurePgGateTarget({ FUSION_PG_TEST_URL_BASE: target }, {
        hasPsql: () => true, probe, provisionEmbedded,
      })).rejects.toThrow(/FUSION_PG_TEST_URL_BASE/);
      expect(probe).not.toHaveBeenCalled();
      expect(provisionEmbedded).not.toHaveBeenCalled();
    },
  );

  it("rejects an unsafe provisioned gate target before publishing or probing it", async () => {
    const { ensurePgGateTarget } = await import("../../__test-utils__/pg-gate-global-setup.js");
    const env: NodeJS.ProcessEnv = {};
    const shutdown = vi.fn(async () => {});
    const probe = vi.fn(() => true);
    await expect(ensurePgGateTarget(env, {
      hasPsql: () => true,
      probe,
      provisionEmbedded: async () => ({ urlBase: "postgresql://localhost:5432", shutdown }),
    })).rejects.toThrow(/FUSION_PG_TEST_URL_BASE/);
    expect(env.FUSION_PG_TEST_URL_BASE).toBeUndefined();
    expect(probe).not.toHaveBeenCalled();
    expect(shutdown).toHaveBeenCalledTimes(1);
  });

  it.each([
    undefined, "malformed", "postgresql://localhost:5432", "postgresql://127.0.0.1:4040",
    "postgresql://unreachable.example,127.0.0.1:5432",
    "postgresql://unreachable.example%2c127.0.0.1:5432",
    "postgresql://unreachable.example,localhost:5432",
    "postgresql://unreachable.example%2clocalhost:5432",
  ])(
    "does not let published availability bypass target validation for %s", async (target) => {
      vi.stubEnv("FUSION_PG_TEST_URL_BASE", target);
      const { PG_AVAILABLE } = await import("../../__test-utils__/pg-test-harness.js");
      expect(PG_AVAILABLE).toBe(false);
      expect(offline.psql).not.toHaveBeenCalled();
      expect(offline.postgres).not.toHaveBeenCalled();
    },
  );

  it.each([
    undefined, "malformed", "postgresql://localhost:5432", "postgresql://127.0.0.1:4040",
    "postgresql://unreachable.example,127.0.0.1:5432",
    "postgresql://unreachable.example%2c127.0.0.1:5432",
    "postgresql://unreachable.example,localhost:5432",
    "postgresql://unreachable.example%2clocalhost:5432",
  ])(
    "guards direct, shared and template harness entry points for %s before any DB client", async (target) => {
      vi.stubEnv("FUSION_PG_TEST_URL_BASE", target);
      const h = await import("../../__test-utils__/pg-test-harness.js");
      const shared = h.createSharedPgTaskStoreTestHarness();
      const outcomes = await Promise.allSettled([
        h.createTaskStoreForTest(),
        shared.beforeAll(),
        h.__pgTestTemplateTestHooks.templateExists(),
        h.__pgTestTemplateTestHooks.dropTemplate(),
        h.__pgTestTemplateTestHooks.createHalfBuiltTemplate(),
      ]);
      for (const outcome of outcomes) {
        expect(outcome.status).toBe("rejected");
        if (outcome.status === "rejected") {
          expect(String(outcome.reason)).toMatch(/FUSION_PG_TEST_URL_BASE/);
        }
      }
      expect(offline.postgres).not.toHaveBeenCalled();
      expect(offline.connections).not.toHaveBeenCalled();
      expect(offline.psql).not.toHaveBeenCalled();
    },
  );

  it.each([
    undefined, "malformed", "postgresql://localhost:5432",
    "postgresql://127.0.0.1:4040", "postgresql://127.0.0.1:61556",
  ])("refuses canonical target drift after a safe import to %s before any DB client", async (target) => {
    vi.stubEnv("FUSION_PG_TEST_URL_BASE", "postgresql://127.0.0.1:61555");
    const h = await import("../../__test-utils__/pg-test-harness.js");
    const shared = h.createSharedPgTaskStoreTestHarness();
    expect(h.PG_AVAILABLE).toBe(true);
    vi.stubEnv("FUSION_PG_TEST_URL_BASE", target);
    const outcomes = await Promise.allSettled([
      h.createTaskStoreForTest(), shared.beforeAll(),
      h.__pgTestTemplateTestHooks.templateExists(),
      h.__pgTestTemplateTestHooks.dropTemplate(),
      h.__pgTestTemplateTestHooks.createHalfBuiltTemplate(),
    ]);
    for (const outcome of outcomes) {
      expect(outcome.status).toBe("rejected");
      if (outcome.status === "rejected") {
        expect(String(outcome.reason)).toMatch(/FUSION_PG_TEST_URL_BASE/);
      }
    }
    expect(offline.postgres).not.toHaveBeenCalled();
    expect(offline.connections).not.toHaveBeenCalled();
    expect(offline.psql).not.toHaveBeenCalled();
  });

  it("accepts equivalent normalized canonical target spelling after import", async () => {
    vi.stubEnv("FUSION_PG_TEST_URL_BASE", "postgresql://ci-postgres.example");
    const h = await import("../../__test-utils__/pg-test-harness.js");
    vi.stubEnv("FUSION_PG_TEST_URL_BASE", "postgresql://CI-POSTGRES.EXAMPLE:5432/");
    await expect(h.createTaskStoreForTest()).rejects.toThrow("offline database client boundary reached");
    expect(offline.postgres).toHaveBeenCalledTimes(1);
  });

  it("honors explicit skip even when a safe target and availability were published", async () => {
    vi.stubEnv("FUSION_PG_TEST_URL_BASE", "postgresql://127.0.0.1:61555");
    vi.stubEnv("FUSION_PG_TEST_SKIP", "1");
    const h = await import("../../__test-utils__/pg-test-harness.js");
    expect(h.PG_AVAILABLE).toBe(false);
    await expect(h.createSharedPgTaskStoreTestHarness().beforeAll()).rejects.toThrow(/FUSION_PG_TEST_SKIP/);
    expect(offline.postgres).not.toHaveBeenCalled();
    expect(offline.connections).not.toHaveBeenCalled();
    expect(offline.psql).not.toHaveBeenCalled();
  });

  it("never lets the global availability publisher reuse a target revoked after import", async () => {
    vi.stubEnv("FUSION_PG_TEST_URL_BASE", "postgresql://127.0.0.1:61555");
    const { publishPgTestAvailability } = await import("../../__test-utils__/vitest-teardown.js");
    vi.stubEnv("FUSION_PG_TEST_URL_BASE", undefined);
    expect(publishPgTestAvailability()).toBe(false);
    expect(offline.psql).not.toHaveBeenCalled();
  });
});
