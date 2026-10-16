import { spawnSync } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { delimiter, join } from "node:path";

export const PG_TEST_URL_BASE =
  process.env.FUSION_PG_TEST_URL_BASE?.trim() ?? "";
export const FUSION_PG_TEST_AVAILABLE_ENV = "FUSION_PG_TEST_AVAILABLE";

// Keep authentication inputs, never libpq host/service/startup overrides.
const PSQL_AUTH_ENV = new Set([
  "PGPASSWORD", "PGSSLMODE", "PGSSLCERT", "PGSSLKEY", "PGSSLROOTCERT",
  "PGSSLCRL", "PGSSLCRLDIR", "PGSSLPASSWORD", "PGCHANNELBINDING",
  "PGSSLMINPROTOCOLVERSION", "PGSSLMAXPROTOCOLVERSION", "PGSSLSNI",
]);

function psqlEnvironment(): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !key.toUpperCase().startsWith("PG") || PSQL_AUTH_ENV.has(key.toUpperCase())));
}

/**
 * FNXC:PgTestTargetSafety 2026-10-16-10:15:
 * A test target must be explicitly named before any probe or database client.
 * Local shared PostgreSQL and the reserved app port are never test targets;
 * explicitly named remote/container CI servers may use their PostgreSQL port.
 * Base URLs exclude database paths and query overrides so probes and DDL use
 * the same host/port and cannot inherit libpq routing parameters.
 */
export function validatePgTestUrlBase(baseUrl: string): URL {
  const refuse = (reason: string): never => {
    throw new Error(`FUSION_PG_TEST_URL_BASE ${reason}`);
  };
  if (!baseUrl.trim()) return refuse("must explicitly name a disposable PostgreSQL test target.");

  let parsed: URL;
  let hostname: string;
  let canonicalHost: string;
  try {
    parsed = new URL(baseUrl);
    // libpq and postgres.js both support comma-separated failover hosts;
    // validating only the apparent first host would leave a second route.
    if (parsed.hostname.includes(",") || decodeURIComponent(parsed.hostname).includes(",")) {
      return refuse("must name exactly one PostgreSQL host; multi-host URLs are forbidden.");
    }
    // HTTP's host parser also canonicalizes numeric IPv4 aliases (127.1,
    // integer/octal/hex forms) and IPv6 before the local-port safety check.
    canonicalHost = new URL(`http://${parsed.host}`).hostname.toLowerCase().replace(/\.$/, "");
    if (canonicalHost.includes(",")) return refuse("must name exactly one PostgreSQL host.");
    hostname = canonicalHost.replace(/^\[|\]$/g, "");
  } catch {
    return refuse("must be a valid PostgreSQL base URL.");
  }
  if (
    !["postgres:", "postgresql:"].includes(parsed.protocol) ||
    !parsed.hostname ||
    !["", "/"].includes(parsed.pathname) ||
    parsed.search || parsed.hash || parsed.port === "0"
  ) {
    return refuse("must be a PostgreSQL host base URL without a database path, query, or fragment.");
  }

  const local = hostname === "localhost" || hostname.endsWith(".localhost") ||
    /^127\./.test(hostname) || hostname === "0.0.0.0" ||
    hostname === "::" || hostname === "::1" || /^::ffff:7f[0-9a-f]{2}:/.test(hostname);
  const port = parsed.port || "5432";
  if (local && (port === "5432" || port === "4040")) {
    return refuse("cannot use local shared port 5432 or reserved port 4040; name a disposable test port.");
  }
  // Explicitly pin every routing field: postgres.js otherwise inherits PGPORT
  // for a URL without a port, even though its URL already names the host.
  parsed.hostname = canonicalHost;
  parsed.port = port;
  parsed.pathname = "/";
  return parsed;
}

function sleepMsSync(ms: number): void {
  if (ms <= 0) return;
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * PostgreSQL-backed tests shell out to `psql` in several legacy fixtures, so
 * a TCP listener alone is insufficient. The client must be executable through
 * the current PATH.
 */
export function hasPsqlClient(pathValue = process.env.PATH ?? ""): boolean {
  const executableNames =
    process.platform === "win32"
      ? [
          "psql",
          ...(process.env.PATHEXT ?? ".EXE;.CMD;.BAT;.COM")
            .split(";")
            .filter(Boolean)
            .map((extension) => `psql${extension.toLowerCase()}`),
        ]
      : ["psql"];
  const accessMode =
    process.platform === "win32" ? constants.F_OK : constants.X_OK;

  for (const directory of pathValue.split(delimiter).filter(Boolean)) {
    for (const executableName of executableNames) {
      try {
        accessSync(join(directory, executableName), accessMode);
        return true;
      } catch {
        // Keep searching PATH.
      }
    }
  }

  return false;
}

/**
 * Verify that the configured target is a usable PostgreSQL test server, not
 * merely a process accepting TCP connections. `-w` makes missing credentials
 * fail immediately, and `SELECT 1` is read-only.
 */
export function probePsqlReady(
  baseUrl: string,
  pathValue = process.env.PATH ?? "",
  timeoutMs = 3_000,
  maxAttempts = 3,
  retryDelayMs = 100,
): boolean {
  let maintenanceUrl: string;
  try {
    const parsed = validatePgTestUrlBase(baseUrl);
    parsed.pathname = "/postgres";
    parsed.search = "";
    parsed.hash = "";
    maintenanceUrl = parsed.toString();
  } catch {
    return false;
  }

  const attempts = Math.max(1, Math.floor(maxAttempts));
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const result = spawnSync(
      "psql",
      [
        "-X",
        "-w",
        maintenanceUrl,
        "-v",
        "ON_ERROR_STOP=1",
        "-qAt",
        "-c",
        "SELECT 1",
      ],
      {
        env: {
          ...psqlEnvironment(),
          PATH: pathValue,
          PGCONNECT_TIMEOUT: String(Math.max(1, Math.ceil(timeoutMs / 1_000))),
        },
        stdio: "ignore",
        timeout: timeoutMs,
      },
    );

    if (result.status === 0 && result.error === undefined) {
      return true;
    }

    if (attempt < attempts) {
      sleepMsSync(retryDelayMs);
    }
  }

  return false;
}

/**
 * Canonical PostgreSQL test availability decision. All four conditions must
 * hold: no explicit skip, a target URL, an executable psql client, and a
 * successful non-interactive read-only query. The query is stronger than a
 * separate TCP probe because it proves network, server, authentication, and
 * query readiness together.
 */
export function isPgTestAvailable(
  baseUrl = process.env.FUSION_PG_TEST_URL_BASE?.trim() ?? "",
  pathValue = process.env.PATH ?? "",
): boolean {
  if (process.env.FUSION_PG_TEST_SKIP === "1") return false;
  try {
    validatePgTestUrlBase(baseUrl);
  } catch {
    return false;
  }
  if (!hasPsqlClient(pathValue)) return false;
  return probePsqlReady(baseUrl, pathValue);
}
