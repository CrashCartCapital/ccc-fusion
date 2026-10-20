import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { writeFile } from "node:fs/promises";
const root = "/Users/ryanpappal/03_CODE/ccc-fusion/.worktrees/request-to-code-v3";
const directory = `${root}/.archive/custody-20261020/decision-context-repair`;
const run = promisify(execFile);
const changed = (await run("git", ["diff", "--name-only", "--", "packages/core", "packages/engine", "scripts/lib/ccc-planning-proof-inventory/cards"], { cwd: root })).stdout.trim().split("\n").filter((p) => /\.(?:ts|mjs)$/.test(p));
const commands = [
  ["--filter", "@fusion/core", "typecheck"], ["--filter", "@fusion/core", "build"],
  ["--filter", "@fusion/engine", "typecheck"], ["--filter", "@fusion/engine", "build"],
  ["--filter", "@runfusion/fusion", "typecheck"], ["--filter", "@runfusion/fusion", "build"],
  ["exec", "eslint", ...changed],
];
const report = { startedAt: new Date().toISOString(), commands: [] };
let failed = false;
for (const [index, args] of commands.entries()) {
  let result;
  const started = Date.now();
  try { result = { ...await run("pnpm", args, { cwd: root, timeout: 180_000, maxBuffer: 8 * 1024 * 1024 }), exitCode: 0 }; }
  catch (error) { result = { stdout: error.stdout ?? "", stderr: error.stderr ?? "", exitCode: Number.isInteger(error.code) ? error.code : 1 }; }
  await writeFile(`${directory}/verify-${index}.log`, `${result.stdout}\n${result.stderr}`, { flag: "wx" });
  report.commands.push({ argv: ["pnpm", ...args], exitCode: result.exitCode, elapsedMs: Date.now() - started });
  if (result.exitCode !== 0) { failed = true; break; }
}
report.completedAt = new Date().toISOString();
await writeFile(`${directory}/verification.json`, `${JSON.stringify(report, null, 2)}\n`, { flag: "wx" });
process.stdout.write(`${JSON.stringify(report)}\n`);
process.exitCode = failed ? 1 : 0;
