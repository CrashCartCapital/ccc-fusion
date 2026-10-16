#!/usr/bin/env node
import { readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { superviseSpawn } from "../packages/core/dist/index.js";
import { verifyCccPlanningInstalledRuntimeReceipt } from "./lib/ccc-planning-installed-runtime.mjs";

// FNXC:CccPlanningAdmission 2026-10-16-09:50: Run only the exact installed qualifier; this administrative step never reads or supplies operator authority confirmation.
async function main(args) {
  if (args.length !== 1) { process.stderr.write("usage: node scripts/ccc-planning-qualify-runtime.mjs <owned-root>\n"); return 2; }
  try {
    const root = await realpath(args[0]);
    const receiptPath = join(root, "evidence", "installed-runtime.json");
    await verifyCccPlanningInstalledRuntimeReceipt(receiptPath);
    const receipt = JSON.parse(await readFile(receiptPath, "utf8"));
    const child = superviseSpawn(process.execPath, [join(receipt.installedRoot, "dist", "ccc-planning-qualification.js"),
      "--root", root, "--runtime-dist-manifest", receipt.distManifestSha256, "--json"], {
      cwd: root, env: { ...process.env, HOME: join(root, "home"), TMPDIR: join(root, "tmp"), PI_OFFLINE: "1" },
      stdio: ["ignore", "inherit", "inherit"], diagnosticLabel: "ccc-planning-explicit-native-qualification", maxLifetimeMs: 120_000,
    });
    const result = await child.waitExit();
    return result.code ?? 1;
  } catch { process.stderr.write("CCC_PLANNING_CONFINEMENT_UNQUALIFIED: installed native qualification failed\n"); return 1; }
}
process.exitCode = await main(process.argv.slice(2));
