import { readFile, realpath, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { prepareNativeCccPlanningQualification } from "@fusion/engine";

const USAGE = "ccc-planning-qualification --root <owned-root> [--runtime-dist-manifest <sha256>] [--json]";
type Deps = Readonly<{ prepare: typeof prepareNativeCccPlanningQualification; stdout(line: string): void; stderr(line: string): void }>;

/** FNXC:CccPlanningAdmission 2026-10-16-09:50: Explicit installed-runtime administration prepares the real seven-probe certificate before any start command. */
export async function runCccPlanningQualificationCommand(argv: readonly string[], deps: Deps = {
  prepare: prepareNativeCccPlanningQualification, stdout: console.log, stderr: console.error,
}): Promise<0 | 1 | 2> {
  const json = argv.includes("--json");
  const values = new Map<string, string>();
  let sawJson = false;
  try {
    for (let index = 0; index < argv.length; index++) {
      const token = argv[index]!;
      if (token === "--json") { if (sawJson) throw new TypeError("duplicate --json"); sawJson = true; continue; }
      if (token !== "--root" && token !== "--runtime-dist-manifest") throw new TypeError(`unknown argument ${token}`);
      const value = argv[++index];
      if (!value || value.startsWith("--") || values.has(token)) throw new TypeError(`invalid or duplicate ${token}`);
      values.set(token, value);
    }
    if (!values.has("--root")) throw new TypeError("--root is required");
    const expected = values.get("--runtime-dist-manifest");
    if (expected !== undefined && !/^[a-f0-9]{64}$/u.test(expected)) throw new TypeError("runtime digest must be a lowercase sha256");
  } catch (error) {
    const errorText = error instanceof Error ? error.message : "invalid arguments";
    if (json) deps.stdout(JSON.stringify({ ok: false, code: "PLAN_USAGE", error: errorText }));
    deps.stderr(`${errorText}\n${USAGE}`);
    return 2;
  }
  try {
    const suppliedRoot = values.get("--root")!;
    const root = await realpath(suppliedRoot);
    if (root !== resolve(suppliedRoot) || root === "/") throw new Error("root must be a canonical owned scratch directory");
    const installed = JSON.parse(await readFile(join(root, "evidence", "installed-runtime.json"), "utf8")) as { installedRoot: string; distManifestSha256: string };
    if (!/^[a-f0-9]{64}$/u.test(installed.distManifestSha256) || await realpath(installed.installedRoot) !== join(root, "install", "node_modules", "@runfusion", "fusion"))
      throw new Error("installed runtime receipt does not belong to this scratch root");
    if (values.has("--runtime-dist-manifest") && values.get("--runtime-dist-manifest") !== installed.distManifestSha256) throw new Error("requested runtime digest differs from the installed receipt");
    try {
      const owner = JSON.parse(await readFile(join(root, "owner.json"), "utf8")) as { schema?: string; nonce?: string; repositoryRealpath?: string };
      if (owner.schema !== "ccc-planning.disposable-target-owner.v1" || !/^[a-f0-9]{32}$/u.test(owner.nonce ?? "")
        || owner.repositoryRealpath !== join(root, "target") || await realpath(join(root, "target")) !== owner.repositoryRealpath) throw new Error("scratch ownership marker differs from target");
    } catch (error) {
      if ((error as { code?: string }).code !== "ENOENT") throw error;
      try { await stat(join(root, "target")); throw new Error("a provisioned target requires its ownership marker"); }
      catch (targetError) { if ((targetError as { code?: string }).code !== "ENOENT") throw targetError; }
    }
    const qualificationPath = await deps.prepare({ scratchRoot: root, runtimeDistManifestSha256: installed.distManifestSha256 });
    const result = { ok: true, qualificationPath, runtimeDistManifestSha256: installed.distManifestSha256 };
    deps.stdout(json ? JSON.stringify(result) : `Native sandbox qualified: ${qualificationPath}`);
    return 0;
  } catch (error) {
    const code = typeof (error as { code?: unknown }).code === "string" ? String((error as { code: string }).code) : "CCC_PLANNING_CONFINEMENT_UNQUALIFIED";
    const detail = error instanceof Error ? error.message : "native sandbox qualification failed";
    if (json) deps.stdout(JSON.stringify({ ok: false, code, error: detail }));
    deps.stderr(`${code}: ${detail}`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  process.exitCode = await runCccPlanningQualificationCommand(process.argv.slice(2));
