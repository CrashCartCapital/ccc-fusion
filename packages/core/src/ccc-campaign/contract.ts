import type { CccPrdProof, CccPrdRequirement, CccPrdSemanticBundle } from "../ccc-prd/types.js";

export const CCC_CAMPAIGN_RECEIPT_SCHEMA = "ccc-campaign.receipt.v1" as const;

type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export type CccCampaignReceiptKind = "proof" | "decision" | "verification";

export type CccCampaignReceipt = {
  schema: typeof CCC_CAMPAIGN_RECEIPT_SCHEMA;
  receiptId: string;
  campaignId: string;
  runId: string;
  receiptKind: CccCampaignReceiptKind;
  compiler: { sourceHash: string; bundleHash: string; schema: string };
  requirements: Array<{ id: string; text: string; acceptance: string }>;
  proofs: Array<{ id: string; command: string }>;
  createdAt: string;
  payload: Record<string, JsonValue>;
  canonicalBytes: string;
};

export type CccCampaignReceiptAdmission = { status: "accepted" | "idempotent" | "conflict"; code: "CF-RECEIPT-ACCEPTED" | "CF-RECEIPT-IDEMPOTENT" | "CF-RECEIPT-COLLISION" };
export type CccCampaignReceiptVerification = { ok: boolean; code: "CF-RECEIPT-VALID" | "CF-RECEIPT-MALFORMED" | "CF-RECEIPT-STALE" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function canonicalJson(value: JsonValue): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("canonical campaign values must be finite");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value).sort(([left], [right]) => left.localeCompare(right));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
}

function copyRequirements(requirements: readonly CccPrdRequirement[]): CccCampaignReceipt["requirements"] {
  return requirements.map(({ id, text, acceptance }) => ({ id, text, acceptance })).sort((left, right) => left.id.localeCompare(right.id));
}

function copyProofs(requirements: readonly CccPrdRequirement[]): CccCampaignReceipt["proofs"] {
  return requirements.flatMap(({ proofs }) => proofs.map(({ id, command }: CccPrdProof) => ({ id, command }))).sort((left, right) => left.id.localeCompare(right.id) || left.command.localeCompare(right.command));
}

function asJsonRecord(value: Record<string, unknown> | undefined): Record<string, JsonValue> {
  const candidate = value ?? {};
  const bytes = canonicalJson(candidate as Record<string, JsonValue>);
  return JSON.parse(bytes) as Record<string, JsonValue>;
}

export function createCampaignReceipt(input: { receiptId: string; campaignId: string; runId: string; receiptKind: CccCampaignReceiptKind; bundle: CccPrdSemanticBundle; createdAt: string; payload?: Record<string, unknown> }): CccCampaignReceipt {
  const envelope = {
    schema: CCC_CAMPAIGN_RECEIPT_SCHEMA,
    receiptId: input.receiptId,
    campaignId: input.campaignId,
    runId: input.runId,
    receiptKind: input.receiptKind,
    compiler: { sourceHash: input.bundle.sourceHash, bundleHash: input.bundle.bundleHash, schema: input.bundle.schema },
    requirements: copyRequirements(input.bundle.requirements),
    proofs: copyProofs(input.bundle.requirements),
    createdAt: input.createdAt,
    payload: asJsonRecord(input.payload),
  } satisfies Omit<CccCampaignReceipt, "canonicalBytes">;
  return { ...envelope, canonicalBytes: canonicalJson(envelope) };
}

export function admitCampaignReceipt(existing: readonly Pick<CccCampaignReceipt, "receiptId" | "canonicalBytes">[], candidate: Pick<CccCampaignReceipt, "receiptId" | "canonicalBytes">): CccCampaignReceiptAdmission {
  const matching = existing.find((receipt) => receipt.receiptId === candidate.receiptId);
  if (!matching) return { status: "accepted", code: "CF-RECEIPT-ACCEPTED" };
  if (matching.canonicalBytes === candidate.canonicalBytes) return { status: "idempotent", code: "CF-RECEIPT-IDEMPOTENT" };
  return { status: "conflict", code: "CF-RECEIPT-COLLISION" };
}

export function verifyCampaignReceipt(receipt: unknown, input: { now: string; maxAgeMs: number }): CccCampaignReceiptVerification {
  if (!isRecord(receipt) || typeof receipt.receiptId !== "string" || typeof receipt.canonicalBytes !== "string" || typeof receipt.createdAt !== "string" || !Number.isFinite(input.maxAgeMs) || input.maxAgeMs < 0) return { ok: false, code: "CF-RECEIPT-MALFORMED" };
  const createdAt = Date.parse(receipt.createdAt);
  const now = Date.parse(input.now);
  if (!Number.isFinite(createdAt) || !Number.isFinite(now)) return { ok: false, code: "CF-RECEIPT-MALFORMED" };
  try {
    const parsed = JSON.parse(receipt.canonicalBytes) as JsonValue;
    if (!isRecord(parsed) || parsed.receiptId !== receipt.receiptId || parsed.createdAt !== receipt.createdAt || canonicalJson(parsed) !== receipt.canonicalBytes) return { ok: false, code: "CF-RECEIPT-MALFORMED" };
  } catch {
    return { ok: false, code: "CF-RECEIPT-MALFORMED" };
  }
  if (now - createdAt > input.maxAgeMs) return { ok: false, code: "CF-RECEIPT-STALE" };
  return { ok: true, code: "CF-RECEIPT-VALID" };
}

export function foldOperatorSnapshot(receipts: readonly Pick<CccCampaignReceipt, "receiptId" | "canonicalBytes">[]): { ok: boolean; code: "CF-SNAPSHOT-READY" | "CF-RECEIPT-COLLISION"; snapshot?: { canonicalBytes: string } } {
  const ordered = [...receipts].sort((left, right) => left.receiptId.localeCompare(right.receiptId) || left.canonicalBytes.localeCompare(right.canonicalBytes));
  for (let index = 1; index < ordered.length; index += 1) {
    if (ordered[index - 1].receiptId === ordered[index].receiptId && ordered[index - 1].canonicalBytes !== ordered[index].canonicalBytes) return { ok: false, code: "CF-RECEIPT-COLLISION" };
  }
  return { ok: true, code: "CF-SNAPSHOT-READY", snapshot: { canonicalBytes: canonicalJson({ schema: "ccc-campaign.operator-snapshot.v1", receipts: ordered.map(({ receiptId, canonicalBytes }) => ({ receiptId, canonicalBytes })) }) } };
}
