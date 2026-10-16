import { createHash } from "node:crypto";
import { CCC_PLANNING_BUDGET_POLICY_V1, CccPlanningRefusal, cccPlanningRole, cccPlanningRunId, listCccPlanningArtifacts,
  parseCccPlanningLiveAuthorityReceipt, readCccPlanningArtifact,
  type AsyncDataLayer, type CccPlanningRunCustody, type TaskStore, type CccPlanningLiveAuthorityReceiptV1, type CustomProvider } from "@fusion/core";
import type { CccProviderPinCheck } from "../agent-runtime.js";
import { assertCccProviderPinned, cccProviderPinEntrySha256, CccProviderPinDriftError } from "./provider-pins.js";
import { createCccStreamGuard } from "../ccc-confinement/degenerate-output.js";
import { resolveNativeCccPlanningQualification } from "./g0-native.js";
import { createCccPlanningArtifactPort } from "./ports.js";
import { listCccPlanningStageArtifacts, requireCccPlanningArtifact } from "./stages/shared.js";
import type { CccToolFidelityReceipt } from "./tool-fidelity-preflight.js";

export type NativeCccPlanningPin = Readonly<{ providerId: string; modelId: string; settingsEntrySha256: string }>;
export function nativeCccPlanningPins(providers: readonly CustomProvider[], receipt: CccPlanningLiveAuthorityReceiptV1): readonly NativeCccPlanningPin[] {
  return Object.freeze(Object.entries(receipt.models).map(([slot, modelId]) => {
    const providerId = receipt.omniRoute.providerIds[slot as keyof typeof receipt.models];
    const matching = providers.filter((p) => p.id === providerId);
    if (matching.length !== 1 || matching[0]!.baseUrl !== receipt.omniRoute.baseUrl)
      throw new CccProviderPinDriftError("missing");
    const pin = Object.freeze({ providerId, modelId, settingsEntrySha256: cccProviderPinEntrySha256(matching[0]!) });
    assertCccProviderPinned({ providers, ...pin });
    return pin;
  }));
}
export function createNativeCccPlanningPinCheck(pins: readonly NativeCccPlanningPin[]): CccProviderPinCheck {
  const frozen = pins.map((pin) => Object.freeze({ ...pin }));
  return (providers) => { for (const pin of frozen) assertCccProviderPinned({ providers, ...pin }); };
}

type NativeRunInput = Readonly<{ layer: AsyncDataLayer; run: CccPlanningRunCustody }>;
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

/** FNXC:CccPlanningNativeAuthority 2026-10-16-09:48: A persisted admission is revision-one immutable data. Reparse exact bytes and bind its derived run identity before it may select a target, model or shell policy. */
export async function readNativeCccPlanningAuthority(input: NativeRunInput): Promise<CccPlanningLiveAuthorityReceiptV1> {
  const records = (await listCccPlanningArtifacts(input.layer, input.run.planningTaskId)).filter((record) => {
    const e = record.envelope;
    return e.kind === "authority_receipt" && e.stageId === "admission" && e.runRevision === 1;
  });
  if (records.length !== 1) throw new CccPlanningRefusal("CCC_PLANNING_AUTHORITY_RECEIPT_REQUIRED", "one immutable admission authority receipt is required");
  const record = records[0]!;
  const value = await readCccPlanningArtifact(input.layer, input.run.planningTaskId, record.key, { expectedDigest: record.envelope.outputDigest });
  if (!value || value.record.envelope.runId !== input.run.runId || value.record.envelope.status !== "complete"
    || value.record.envelope.kind !== "authority_receipt" || value.record.envelope.stageId !== "admission" || value.record.envelope.runRevision !== 1
    || value.record.envelope.producer.kind !== "controller" || value.record.envelope.producer.roleId !== "controller"
    || sha(value.text) !== record.envelope.outputDigest) throw new CccPlanningRefusal("CCC_PLANNING_AUTHORITY_RECEIPT_INVALID", "admission receipt custody or bytes differ");
  let confirmed: string;
  try { confirmed = (JSON.parse(value.text) as CccPlanningLiveAuthorityReceiptV1).operatorConfirmation; }
  catch { throw new CccPlanningRefusal("CCC_PLANNING_AUTHORITY_RECEIPT_INVALID", "admission receipt is not JSON"); }
  const parsed = parseCccPlanningLiveAuthorityReceipt(new TextEncoder().encode(value.text), {
    confirmDigest: confirmed, now: new Date().toISOString(), budgetPolicy: CCC_PLANNING_BUDGET_POLICY_V1,
  });
  if (!parsed.ok) throw new CccPlanningRefusal(parsed.code, parsed.detail, parsed.field);
  const receipt = parsed.receipt;
  if (receipt.project.projectId !== input.run.projectId || receipt.mode !== input.run.mode || receipt.budgetProfile !== input.run.budgetProfile
    || receipt.runtime.distManifestSha256 !== input.run.runtimeDistManifestSha256 || receipt.deadlineAt !== input.run.deadlineAt
    || cccPlanningRunId({ projectId: input.run.projectId, requestDigest: receipt.request.sha256, receiptSha256: parsed.receiptSha256 }) !== input.run.runId) {
    throw new CccPlanningRefusal("CCC_PLANNING_AUTHORITY_RECEIPT_INVALID", "admission receipt does not bind this run");
  }
  return receipt;
}

/** Fresh settings must equal the successful preflight entry; computing a fresh digest and trusting it would admit drift. */
export async function resolveNativeCccPlanningWriterPolicy(input: NativeRunInput & Readonly<{ store: TaskStore }>) {
  const receipt = await readNativeCccPlanningAuthority(input);
  const artifacts = createCccPlanningArtifactPort(input.layer);
  const values = await listCccPlanningStageArtifacts({ run: input.run, artifacts });
  const value = requireCccPlanningArtifact(values, "tool_fidelity_receipt", "controller", "preflight");
  let preflight: CccToolFidelityReceipt;
  try { preflight = JSON.parse(value.text) as CccToolFidelityReceipt; }
  catch { throw new CccProviderPinDriftError("digest"); }
  const writers = Array.isArray(preflight.lineages) ? preflight.lineages.filter((lineage) => lineage.lineageId === "preflight:writer") : [];
  const writer = writers?.[0];
  const expectedModel = cccPlanningRole("implementation-writer").modelId;
  const slot = (Object.keys(receipt.models) as Array<keyof typeof receipt.models>).find((key) => receipt.models[key] === expectedModel)!;
  if (preflight.schema !== "ccc-tool-fidelity.v1" || preflight.piVersion !== "0.81.1" || !preflight.passed || writers?.length !== 1 || !writer
    || writer.modelId !== expectedModel || writer.providerId !== receipt.omniRoute.providerIds[slot]) {
    throw new CccProviderPinDriftError("model-id");
  }
  const pin = Object.freeze({ providerId: writer.providerId, modelId: writer.modelId, settingsEntrySha256: writer.settingsEntrySha256 });
  const providerPinCheck = createNativeCccPlanningPinCheck([pin]);
  const settings = await input.store.getSettings();
  providerPinCheck(settings.customProviders ?? []);
  const provider = settings.customProviders?.find((entry) => entry.id === pin.providerId);
  if (provider?.baseUrl !== receipt.omniRoute.baseUrl) throw new CccProviderPinDriftError("not-loopback");
  const shell = await resolveNativeCccPlanningQualification(receipt);
  return Object.freeze({ shell, providerPinCheck, createStreamGuard: () => createCccStreamGuard() });
}
