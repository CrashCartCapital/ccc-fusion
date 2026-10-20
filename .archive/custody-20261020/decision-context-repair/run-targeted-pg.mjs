// Evidence harness: fresh owned PostgreSQL per invocation; never the retained live-proof database.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, writeFile } from "node:fs/promises";
import { startOwnedPostgres } from "../../../scripts/lib/ccc-planning-serve-lane.mjs";
const root = "/Users/ryanpappal/03_CODE/ccc-fusion/.worktrees/request-to-code-v3";
const phase = process.argv[2];
if (!["red", "green", "host-fixture"].includes(phase)) throw new Error("phase must be red, green or host-fixture");
const scratch = await mkdtemp(`/private/tmp/ccc-decision-context-${phase}-`);
const run = promisify(execFile);
const commands = phase === "host-fixture" ? [
  ["--filter", "@fusion/engine", "exec", "vitest", "run", "src/__tests__/ccc-planning-host.real-pg.test.ts", "--project=engine-default", "--silent=passed-only", "--reporter=dot"],
] : [
  ["--filter", "@fusion/core", "exec", "vitest", "run", "--config", "vitest.pg.config.ts", "src/__tests__/postgres/ccc-planning-control.pg.test.ts", "--silent=passed-only", "--reporter=dot"],
  ["--filter", "@fusion/engine", "exec", "vitest", "run", "src/__tests__/ccc-planning-stages-front.real-pg.test.ts", "--project=engine-default", "--silent=passed-only", "--reporter=dot"],
];
let pg;
let failure = false;
const report = { phase, scratch, startedAt: new Date().toISOString(), commands: [] };
try {
  pg = await startOwnedPostgres({ dataDir: `${scratch}/pg`, logPath: `${scratch}/postgres.log`, pgBin: "/opt/homebrew/opt/postgresql@16/bin" });
  report.port = pg.port;
  for (const [index, args] of commands.entries()) {
    const started = Date.now();
    let result;
    try { result = { ...await run("pnpm", args, { cwd: root, env: { ...process.env, PATH: `/opt/homebrew/opt/postgresql@16/bin:${process.env.PATH}`,
      FUSION_PG_TEST_URL_BASE: `postgresql://postgres@127.0.0.1:${pg.port}` }, timeout: 180_000, maxBuffer: 4 * 1024 * 1024 }), exitCode: 0 }; }
    catch (error) { result = { stdout: error.stdout ?? "", stderr: error.stderr ?? "", exitCode: Number.isInteger(error.code) ? error.code : 1 }; }
    await writeFile(`${scratch}/${index}.log`, `${result.stdout}\n${result.stderr}`, { flag: "wx" });
    report.commands.push({ argv: ["pnpm", ...args], exitCode: result.exitCode, elapsedMs: Date.now() - started, log: `${scratch}/${index}.log` });
    failure ||= result.exitCode !== 0;
  }
} finally {
  if (pg) { try { await pg.stop(); report.postgresStopped = true; } catch (error) { report.postgresStopped = false; failure = true; report.stopError = error.code ?? error.name; } }
  report.completedAt = new Date().toISOString();
  await writeFile(`${scratch}/report.json`, `${JSON.stringify(report, null, 2)}\n`, { flag: "wx" });
  process.stdout.write(`${JSON.stringify(report)}\n`);
}
process.exitCode = failure ? 1 : 0;
