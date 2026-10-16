import { createHash } from "node:crypto";
import {
  CCC_PLANNING_BUDGET_POLICY_V1, CCC_PLANNING_SOURCE_POLICY_I2, CccPlanningRefusal,
  admitCccPlanningRun, assessCccPlanningFit, canonicalCccPrdJson, cccPlanningCriticalPathMs,
  cccPlanningGrantDigest, cccPlanningPolicyDigest, cccPlanningRunId, cccPlanningSourcePolicySha256,
  decideCccPlanningTargetAdmission, inspectCccPlanningRun, parseCccPlanningLiveAuthorityReceipt,
  type AsyncDataLayer, type CccPlanningAdmissionInput, type CccPlanningBudgetProfile,
  type CccPlanningLiveAuthorityReceiptV1, type CccPlanningMode, type CccPlanningRunCustody, type CustomProvider,
} from "@fusion/core";
import { validateCccLoopbackHttpUrl } from "../ccc-loopback-policy.js";
import { assertCccProviderPinned, cccProviderPinEntrySha256 } from "./provider-pins.js";

export type CccPlanningStartInput = Readonly<{ projectId: string; requestBytes: Uint8Array; receiptBytes: Uint8Array;
  confirmAuthority: string; mode: CccPlanningMode; budgetProfile: CccPlanningBudgetProfile; actor: string }>;
export type CccPlanningRuntimeIdentity = Readonly<{ installedRuntimeReceiptSha256: string; distManifestSha256: string;
  packageVersion: string; keepaliveModelSource: string }>;
export type CccPlanningG0Deps = Readonly<{
  now(): string;
  runtimeIdentity(receipt: CccPlanningLiveAuthorityReceiptV1): Promise<CccPlanningRuntimeIdentity>;
  providers(): Promise<readonly CustomProvider[]>;
  openProject(projectId: string): Promise<Readonly<{ layer: AsyncDataLayer; projectPath: string; close(): Promise<void> }>>;
  assertTarget(receipt: CccPlanningLiveAuthorityReceiptV1, projectPath: string): Promise<void>;
  qualify(receipt: CccPlanningLiveAuthorityReceiptV1): Promise<void>;
  findRun?: (layer: AsyncDataLayer, runId: string) => Promise<CccPlanningRunCustody | null>;
  admit?: typeof admitCccPlanningRun;
}>;
export type CccPlanningStartResult = Readonly<{ runId: string; projectId: string; planningTaskId: string; revision: number;
  state: CccPlanningRunCustody["state"]; stateCode: string | null; mode: CccPlanningMode; budgetProfile: CccPlanningBudgetProfile;
  policyDigest: string; deadlineAt: string; receiptSha256: string;
  allocations: Readonly<{ planning: number; implementation: number; reviewProof: number }>; plannedPlanningNodes: number }>;

const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const SECRET_PATH = /(?:^|[\s`'"(/\\])(?:\.agentsecrets|\.env(?:\.[^\s/\\`'"),]*)?|\.envrc|\.npmrc|_secrets)(?=$|[\s/\\`'"),.])/iu;

/** FNXC:CccPlanningAdmission 2026-10-16-09:35: Reject authority, scope, policy and budget before any mutable qualification scratch or admission effect. */
export async function startCccPlanningRun(input: CccPlanningStartInput, deps: CccPlanningG0Deps): Promise<CccPlanningStartResult> {
  const parsed = parseCccPlanningLiveAuthorityReceipt(input.receiptBytes, {
    confirmDigest: input.confirmAuthority, now: deps.now(), budgetPolicy: CCC_PLANNING_BUDGET_POLICY_V1,
  });
  if (!parsed.ok) {
    if (parsed.code === "CCC_PLANNING_AUTHORITY_RECEIPT_UNCONFIRMED") {
      throw Object.assign(new Error(parsed.detail), { code: "G0_AUTHORITY_MISMATCH", detail: parsed.detail, field: parsed.field });
    }
    throw new CccPlanningRefusal(parsed.code, parsed.detail, parsed.field);
  }
  const { receipt, receiptSha256 } = parsed;
  if (receipt.project.projectId !== input.projectId || receipt.mode !== input.mode || receipt.budgetProfile !== input.budgetProfile)
    throw new CccPlanningRefusal("CCC_PLANNING_AUTHORITY_RECEIPT_INVALID", "project, mode and budget profile must match the authority receipt");
  let request: string;
  try { request = new TextDecoder("utf-8", { fatal: true }).decode(input.requestBytes).replace(/\r\n?/gu, "\n"); }
  catch { throw new CccPlanningRefusal("CCC_PLANNING_REQUEST_INVALID", "request must be valid UTF-8"); }
  const bytes = new TextEncoder().encode(request);
  if (bytes.byteLength < 1 || bytes.byteLength > 131_072 || request.includes("\0")) throw new CccPlanningRefusal("CCC_PLANNING_REQUEST_INVALID", "normalized request must contain 1..131072 UTF-8 bytes without NUL");
  if (bytes.byteLength !== receipt.request.byteLength || sha256(bytes) !== receipt.request.sha256)
    throw new CccPlanningRefusal("CCC_PLANNING_REQUEST_DIGEST_MISMATCH", "normalized request bytes do not match the authority receipt");
  if (/^### Requirement\b|^- \[AC-/mu.test(request)) throw new CccPlanningRefusal("CCC_PLANNING_REQUEST_CONTAINS_PRD_GRAMMAR", "start expects a plain markdown request");
  if (SECRET_PATH.test(request)) throw new CccPlanningRefusal("CCC_PLANNING_REQUEST_INVALID", "request targets a secret-bearing path");
  if (input.budgetProfile === "large" && !receipt.largeAuthorized)
    throw new CccPlanningRefusal("CCC_PLANNING_LARGE_NOT_AUTHORIZED", "large budget was not authorized");
  if (receipt.sourceToolPolicy.policyId !== CCC_PLANNING_SOURCE_POLICY_I2.policyId || receipt.sourceToolPolicy.sha256 !== cccPlanningSourcePolicySha256())
    throw new CccPlanningRefusal("CCC_PLANNING_SOURCE_POLICY_MISMATCH", "source policy differs from the admitted policy");
  const fit = assessCccPlanningFit({ leaves: 0, remainingPlanning: receipt.phaseCallCaps.planning,
    criticalPathMs: cccPlanningCriticalPathMs({ mode: input.mode, providerTasks: 0, maxConcurrency: 1 }).planningMs,
    remainingDeadlineMs: Date.parse(receipt.deadlineAt) - Date.parse(deps.now()) });
  if (!fit.ok) throw new CccPlanningRefusal(fit.code, canonicalCccPrdJson(fit.shortfalls));
  if (!validateCccLoopbackHttpUrl(receipt.omniRoute.baseUrl).ok) throw new CccPlanningRefusal("CCC_PLANNING_ENDPOINT_NOT_LOOPBACK", "OmniRoute must use an admitted loopback URL");
  const runtime = await deps.runtimeIdentity(receipt);
  if (runtime.keepaliveModelSource !== "fusion-receipt-adapter" || Object.entries(receipt.runtime).some(([key, value]) => runtime[key as keyof CccPlanningRuntimeIdentity] !== value))
    throw new CccPlanningRefusal("CCC_PLANNING_RUNTIME_NOT_PERMITTED", "installed runtime identity differs from the authority receipt");
  const providers = await deps.providers();
  if (new Set(Object.values(receipt.omniRoute.providerIds)).size !== 3) throw new CccPlanningRefusal("CCC_PLANNING_REJECTED_MODEL_IDENTITY", "three distinct providers are required");
  for (const slot of ["glm53", "glm53Flash", "minimaxM3"] as const) {
    const provider = providers.find((p) => p.id === receipt.omniRoute.providerIds[slot]);
    if (!provider || provider.baseUrl !== receipt.omniRoute.baseUrl) throw new CccPlanningRefusal("CCC_PLANNING_REJECTED_MODEL_IDENTITY", `missing or mismatched pinned provider ${slot}`);
    assertCccProviderPinned({ providers, providerId: provider.id, modelId: receipt.models[slot], settingsEntrySha256: cccProviderPinEntrySha256(provider) });
  }
  const targetAdmission = decideCccPlanningTargetAdmission({ receipt, certificate: null, mode: input.mode });
  if (!targetAdmission.admitted) throw new CccPlanningRefusal(targetAdmission.code, "target requires a native qualification certificate");
  const allocation = CCC_PLANNING_BUDGET_POLICY_V1.profiles[`${input.mode}:${input.budgetProfile}`];
  const grant: CccPlanningAdmissionInput["grant"] = { schema: "ccc-planning.grant.v1", mode: input.mode, budgetProfile: input.budgetProfile,
    budgetPolicyVersion: receipt.budgetPolicyVersion, allocations: { planning: allocation.planning, implementation: allocation.implementation, reviewProof: allocation.reviewProof },
    research: { fetches: CCC_PLANNING_SOURCE_POLICY_I2.maxFetchesPerRun, bytes: CCC_PLANNING_SOURCE_POLICY_I2.maxRawBytesPerRun },
    deadlineAt: receipt.deadlineAt, sourcePolicyId: receipt.sourceToolPolicy.policyId, amendmentSeq: 0 };
  const admission: CccPlanningAdmissionInput = { projectId: input.projectId, mode: input.mode, budgetProfile: input.budgetProfile,
    request: { bytes, sha256: sha256(bytes) }, receipt, receiptSha256, receiptCanonicalJson: canonicalCccPrdJson(receipt),
    runtimeDistManifestSha256: runtime.distManifestSha256, targetRepository: receipt.target.repositoryRealpath,
    admittedBase: receipt.target.baseCommit, grant, policyDigest: cccPlanningPolicyDigest(), plannedLeaves: 0 };
  const runId = cccPlanningRunId({ projectId: input.projectId, requestDigest: receipt.request.sha256, receiptSha256 });
  await deps.qualify(receipt);
  const opened = await deps.openProject(input.projectId);
  const findRun = deps.findRun ?? (async (layer, id) => {
    try { const status = await inspectCccPlanningRun(layer, id); return { ...status, kind: "planning" as const,
      grantDigest: cccPlanningGrantDigest(grant), importId: status.import?.importId ?? null, runtimeDistManifestSha256: runtime.distManifestSha256 }; }
    catch (error) { if ((error as { code?: string }).code === "CCC_PLANNING_RUN_NOT_FOUND") return null; throw error; }
  });
  try {
    if (opened.projectPath !== receipt.target.repositoryRealpath)
      throw new CccPlanningRefusal("CCC_PLANNING_TARGET_NOT_DISPOSABLE", "registered project path differs from the receipted target");
    let run = await findRun(opened.layer, runId);
    if (!run) {
      await deps.assertTarget(receipt, opened.projectPath);
      try { run = await (deps.admit ?? admitCccPlanningRun)(opened.layer, admission); }
      catch (error) {
        if ((error as { code?: string }).code !== "CCC_PLANNING_AUTHORITY_RECEIPT_CONSUMED") throw error;
        run = await findRun(opened.layer, runId);
        if (!run) throw error;
      }
    }
    return { runId: run.runId, projectId: run.projectId, planningTaskId: run.planningTaskId, revision: run.revision, state: run.state,
      stateCode: (run as CccPlanningRunCustody & { stateCode?: string | null }).stateCode ?? null,
      mode: run.mode, budgetProfile: run.budgetProfile, policyDigest: admission.policyDigest, deadlineAt: run.deadlineAt,
      receiptSha256, allocations: grant.allocations, plannedPlanningNodes: fit.nodes };
  } finally { await opened.close(); }
}
