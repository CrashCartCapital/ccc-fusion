import { createHash } from "node:crypto";
import { lstat, readFile, realpath, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { canonicalCccPrdJson, CccPlanningRefusal, getCccPlanningRunForTask, listCccPlanningArtifacts,
  readCccPlanningArtifact, superviseSpawn, type AsyncDataLayer, type CccPlanningLiveAuthorityReceiptV1,
  type CccPlanningRunStatusV1, type CustomProvider } from "@fusion/core";
import { CCC_WRITER_SHELL_PROFILE_TEMPLATE_SHA256, qualifyCccConfinedShell, readCccConfinementOsBuild,
  type CccConfinementLimits, type CccConfinementQualificationV1 } from "../ccc-confinement/confined-shell.js";
import { discoverCccToolchain } from "../ccc-confinement/toolchain-discovery.js";
import { assertCccPlanningOwnedDisposableTarget } from "./disposable-target.js";
import type { CccPlanningG0Deps, CccPlanningRuntimeIdentity } from "./g0.js";
import { computeCccRuntimeDistManifestSha256, resolveCccRuntimeDistRoot } from "./runtime-digest.js";
import { readCccPlanningSpecReady } from "./spec-ready.js";
import { createCccPlanningArtifactPort } from "./ports.js";
import { readNativeCccPlanningProofCertificate } from "./proof-certificate.js";
import { inspectCccSemanticProofSandboxReadiness } from "../ccc-campaign-proof-sandbox.js";

const sha = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const PROBES = ["network-denied", "loopback-port-allowed", "outside-read-denied", "sibling-signal-denied", "denied-name-in-root", "env-scrubbed", "escaper-reaped"] as const;
const LIMITS: CccConfinementLimits = Object.freeze({ wallMsCeiling: 600_000, cpuSeconds: 600, fileSizeBlocks: 131_072, maxOutputBytes: 1_048_576, maxReapPasses: 20 });
type QualificationCache = Readonly<{ schema: "ccc-planning.g0-qualification.v1"; runtimeDistManifestSha256: string; nativeQualification: CccConfinementQualificationV1 }>;

/** FNXC:CccPlanningAdmission 2026-10-16-09:40: Seven real native probes are prepared explicitly; start only reads their immutable exact-runtime certificate. */
export async function prepareNativeCccPlanningQualification(input: Readonly<{ scratchRoot: string; runtimeDistManifestSha256: string }>): Promise<string> {
  if (!/^[a-f0-9]{64}$/u.test(input.runtimeDistManifestSha256)) throw new TypeError("runtime digest must be a sha256");
  const runtimeRoot = resolveCccRuntimeDistRoot(import.meta.url);
  if (runtimeRoot === null || await computeCccRuntimeDistManifestSha256(runtimeRoot) !== input.runtimeDistManifestSha256)
    throw new CccPlanningRefusal("CCC_PLANNING_RUNTIME_NOT_PERMITTED", "qualification must run from the exact installed runtime it certifies");
  const toolchain = await discoverCccToolchain({});
  const nativeQualification = await qualifyCccConfinedShell({ toolchain, scratchRoot: input.scratchRoot });
  if (nativeQualification.probes.length !== PROBES.length || PROBES.some((probe) => !nativeQualification.probes.some((p) => p.probe === probe && p.passed)))
    throw new CccPlanningRefusal("CCC_PLANNING_CONFINEMENT_UNQUALIFIED", "native qualification did not pass all seven probes");
  const path = join(input.scratchRoot, "evidence", "confinement-qualification.json");
  const cache: QualificationCache = { schema: "ccc-planning.g0-qualification.v1", runtimeDistManifestSha256: input.runtimeDistManifestSha256, nativeQualification };
  await writeFile(path, canonicalCccPrdJson(cache), { flag: "wx", mode: 0o444 });
  return path;
}

export async function resolveNativeCccPlanningQualification(receipt: CccPlanningLiveAuthorityReceiptV1): Promise<Readonly<{
  qualification: Readonly<{ receiptSha256: string; profileTemplateSha256: string; osBuild: string }>;
  limits: CccConfinementLimits; nativeQualification: CccConfinementQualificationV1;
}>> {
  try {
    if (!(await inspectCccSemanticProofSandboxReadiness()).ready) throw new Error("native sandbox backend is unavailable");
    const path = join(receipt.target.scratchRoot, "evidence", "confinement-qualification.json");
    const metadata = await lstat(path);
    if (!metadata.isFile() || metadata.isSymbolicLink() || metadata.size > 65_536 || (metadata.mode & 0o222) !== 0 || await realpath(path) !== path) throw new Error("certificate is not a bounded immutable regular file");
    const bytes = await readFile(path);
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const cache = JSON.parse(text) as QualificationCache;
    if (canonicalCccPrdJson(cache) !== text || Object.keys(cache).sort().join() !== "nativeQualification,runtimeDistManifestSha256,schema"
      || cache.schema !== "ccc-planning.g0-qualification.v1" || cache.runtimeDistManifestSha256 !== receipt.runtime.distManifestSha256) throw new Error("certificate runtime binding differs");
    const native = cache.nativeQualification;
    const toolchain = await discoverCccToolchain({});
    if (native.schema !== "ccc-confinement-qualification.v1" || native.osBuild !== readCccConfinementOsBuild()
      || native.profileTemplateSha256 !== CCC_WRITER_SHELL_PROFILE_TEMPLATE_SHA256 || native.toolchainSha256 !== toolchain.toolchainSha256
      || !Array.isArray(native.probes) || native.probes.length !== PROBES.length || new Set(native.probes.map((p) => p.probe)).size !== PROBES.length
      || PROBES.some((probe) => !native.probes.some((p) => p.probe === probe && p.passed === true))) throw new Error("native qualification binding or probe failed");
    return { qualification: { receiptSha256: sha(bytes), profileTemplateSha256: native.profileTemplateSha256, osBuild: native.osBuild }, limits: LIMITS, nativeQualification: native };
  } catch (error) {
    if (error instanceof CccPlanningRefusal) throw error;
    throw new CccPlanningRefusal("CCC_PLANNING_CONFINEMENT_UNQUALIFIED", `cached native qualification unavailable: ${error instanceof Error ? error.message : "invalid certificate"}`);
  }
}

async function nativeRuntimeIdentity(receipt: CccPlanningLiveAuthorityReceiptV1): Promise<CccPlanningRuntimeIdentity> {
  try {
    const bytes = await readFile(join(receipt.target.scratchRoot, "evidence", "installed-runtime.json"));
    const installed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as {
      installedRoot: string; packageVersion: string; distManifestSha256: string; piAi: { keepaliveModelSource: string };
    };
    const distRoot = resolveCccRuntimeDistRoot(import.meta.url);
    if (distRoot === null || await realpath(join(installed.installedRoot, "dist")) !== await realpath(distRoot)) throw new Error("start must run from the receipted installed runtime");
    const packageJson = JSON.parse(await readFile(join(dirname(distRoot), "package.json"), "utf8")) as { name: string; version: string };
    if (packageJson.name !== "@runfusion/fusion" || packageJson.version !== installed.packageVersion) throw new Error("installed package differs");
    const distManifestSha256 = await computeCccRuntimeDistManifestSha256(distRoot);
    if (distManifestSha256 !== installed.distManifestSha256) throw new Error("installed dist differs");
    return { installedRuntimeReceiptSha256: sha(bytes), distManifestSha256, packageVersion: installed.packageVersion, keepaliveModelSource: installed.piAi.keepaliveModelSource };
  } catch (error) { throw new CccPlanningRefusal("CCC_PLANNING_RUNTIME_NOT_PERMITTED", `installed runtime receipt unavailable: ${error instanceof Error ? error.message : "invalid receipt"}`); }
}

async function readOnlyGit(args: readonly string[], cwd: string): Promise<{ code: number; stdout: string }> {
  const child = superviseSpawn("git", ["--no-replace-objects", "-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", ...args], {
    cwd, env: { PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0", LANG: "C" },
    stdio: ["ignore", "pipe", "pipe"], diagnosticLabel: "ccc-planning-g0-target", maxLifetimeMs: 2_000,
  });
  let stdout = ""; let overflow = false;
  child.child.stdout?.on("data", (bytes: Buffer) => { if (stdout.length + bytes.length <= 1_048_576) stdout += bytes.toString("utf8"); else { overflow = true; child.kill("SIGTERM"); } });
  child.child.stderr?.resume();
  const exit = await child.waitExit();
  return { code: overflow ? -1 : exit.code ?? -1, stdout };
}

export function createNativeCccPlanningG0Deps(openProject: CccPlanningG0Deps["openProject"]): CccPlanningG0Deps {
  return {
    now: () => new Date().toISOString(), openProject, runtimeIdentity: nativeRuntimeIdentity,
    providers: async () => {
      try {
        const settings = JSON.parse(await readFile(join(homedir(), ".fusion", "settings.json"), "utf8")) as { customProviders?: CustomProvider[] };
        if (!Array.isArray(settings.customProviders)) throw new Error("missing pins");
        return settings.customProviders;
      } catch { throw new CccPlanningRefusal("CCC_PLANNING_REJECTED_MODEL_IDENTITY", "pinned custom provider configuration cannot be read"); }
    },
    qualify: async (receipt) => { await resolveNativeCccPlanningQualification(receipt); },
    assertTarget: async (receipt, projectPath) => {
      const result = await assertCccPlanningOwnedDisposableTarget({ receipt, registeredProjectPath: projectPath, git: readOnlyGit, readFile, realpath });
      if (!result.ok) throw new CccPlanningRefusal(result.code, result.check);
    },
  };
}

/** Completion is a verified native artifact closure, never an alias for a successful-looking state row. */
export async function readNativeCccPlanningCompletionEvidence(layer: AsyncDataLayer, status: CccPlanningRunStatusV1): Promise<Readonly<{
  oracleSuiteHash: string; proofCertificateId?: string;
}>> {
  if (status.mode === "build") {
    const certificate = await readNativeCccPlanningProofCertificate({ layer, status });
    if (!certificate) throw new CccPlanningRefusal("CCC_PLANNING_FINAL_JUDGMENT_MISSING", "native accepted proof certificate is required");
    return certificate;
  }
  const run = await getCccPlanningRunForTask(layer, status.planningTaskId);
  if (!run || run.runId !== status.runId || run.revision !== status.revision || run.state !== status.state)
    throw new CccPlanningRefusal("CCC_PLANNING_REVIEWED_BYTES_DRIFT", "status and native run custody differ");
  const records = await listCccPlanningArtifacts(layer, run.planningTaskId);
  const ready = records.filter((record) => record.envelope.kind === "spec_ready" && record.envelope.runId === run.runId
    && record.envelope.runRevision === run.revision && record.envelope.status === "complete")
    .sort((a, b) => b.envelope.publishedAt.localeCompare(a.envelope.publishedAt))[0];
  if (!ready) throw new CccPlanningRefusal("CCC_PLANNING_FINAL_JUDGMENT_MISSING", "native spec-ready artifact is missing");
  const closure = await readCccPlanningSpecReady({ run, specReady: { artifactKey: ready.key, digest: ready.envelope.outputDigest }, artifacts: createCccPlanningArtifactPort(layer) });
  const audit = await readCccPlanningArtifact(layer, run.planningTaskId, closure.reviewed.oracleAudit.artifactKey, { expectedDigest: closure.reviewed.oracleAudit.digest });
  let value: { schema?: string; verdict?: string; oracleSuiteHash?: string; verifierBundle?: { artifactKey?: string; digest?: string } };
  try { value = JSON.parse(audit?.text ?? ""); } catch { throw new CccPlanningRefusal("CCC_PLANNING_FINAL_JUDGMENT_MISSING", "native oracle audit is missing or invalid"); }
  if (value.schema !== "ccc-planning.verifier-audit.v1" || value.verdict !== "pass" || !/^[a-f0-9]{64}$/u.test(value.oracleSuiteHash ?? "")
    || value.verifierBundle?.artifactKey !== closure.reviewed.verifierBundle.artifactKey || value.verifierBundle.digest !== closure.reviewed.verifierBundle.digest)
    throw new CccPlanningRefusal("CCC_PLANNING_FINAL_JUDGMENT_MISSING", "oracle audit does not bind the reviewed verifier");
  return { oracleSuiteHash: value.oracleSuiteHash! };
}
