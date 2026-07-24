type Admission = { status: "admitted" | "blocked"; code: string; remaining?: number };
type ProtectedActionIntent = { kind: string; target: string; operatorDecision: string; requiresOperatorDecision: true };

function hasOwn(value: Record<string, unknown>, field: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, field);
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function canonicalValue(value: unknown): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") return Number.isFinite(value) ? JSON.stringify(value) : "[non-finite]";
  if (Array.isArray(value)) return `[${value.map(canonicalValue).join(",")}]`;
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonicalValue(record[key])}`).join(",")}}`;
  }
  return `[${typeof value}]`;
}

export function evaluateCampaignCeiling(input: { ceiling: unknown; consumed: number }): Admission {
  if (input.ceiling === undefined || input.ceiling === null) return { status: "blocked", code: "CF-CEILING-MISSING" };
  if (input.ceiling === "unbounded") return { status: "blocked", code: "CF-CEILING-UNBOUNDED" };
  if (!isPositiveInteger(input.ceiling) || !Number.isInteger(input.consumed) || input.consumed < 0) return { status: "blocked", code: "CF-CEILING-INVALID" };
  const remaining = Math.max(0, input.ceiling - input.consumed);
  if (remaining === 0) return { status: "blocked", code: "CF-CEILING-EXHAUSTED", remaining };
  return { status: "admitted", code: "CF-CEILING-AVAILABLE", remaining };
}

export function evaluateDeclaredDrift(input: { fields: readonly string[]; baseline: Record<string, unknown>; current: Record<string, unknown> }): Admission {
  for (const field of input.fields) {
    if (!hasOwn(input.baseline, field) || !hasOwn(input.current, field)) return { status: "blocked", code: `CF-DRIFT-FIELD-ABSENT:${field}` };
    if (canonicalValue(input.baseline[field]) !== canonicalValue(input.current[field])) return { status: "blocked", code: `CF-DRIFT-FIELD-CHANGED:${field}` };
  }
  return { status: "admitted", code: "CF-DRIFT-UNCHANGED" };
}

type DecisionReceipt = {
  schema: "ccc-campaign.decision.v1";
  decisionId: string;
  kind: string;
  target: string;
  packetHash: string;
  bundleHash: string;
  operatorDecision: string;
  createdAt: string;
  expiresAt: string;
};

function isDecisionReceipt(value: unknown): value is DecisionReceipt {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return candidate.schema === "ccc-campaign.decision.v1" && ["decisionId", "kind", "target", "packetHash", "bundleHash", "operatorDecision", "createdAt", "expiresAt"].every((field) => typeof candidate[field] === "string");
}

export function admitProtectedAction(input: { intent: ProtectedActionIntent; packetHash: string; bundleHash: string; now: string; decisionReceipt?: unknown; consumedDecisionIds?: readonly string[] }): Admission {
  if (input.decisionReceipt === undefined) return { status: "blocked", code: "CF-DECISION-MISSING" };
  if (!isDecisionReceipt(input.decisionReceipt)) return { status: "blocked", code: "CF-DECISION-MALFORMED" };
  const decision = input.decisionReceipt;
  const now = Date.parse(input.now);
  const expiresAt = Date.parse(decision.expiresAt);
  if (!Number.isFinite(now) || !Number.isFinite(expiresAt)) return { status: "blocked", code: "CF-DECISION-MALFORMED" };
  if (now > expiresAt) return { status: "blocked", code: "CF-DECISION-STALE" };
  if (input.consumedDecisionIds?.includes(decision.decisionId)) return { status: "blocked", code: "CF-DECISION-REPLAY" };
  if (decision.kind !== input.intent.kind) return { status: "blocked", code: "CF-DECISION-KIND-MISMATCH" };
  if (decision.target !== input.intent.target) return { status: "blocked", code: "CF-DECISION-TARGET-MISMATCH" };
  if (decision.packetHash !== input.packetHash) return { status: "blocked", code: "CF-DECISION-PACKET-MISMATCH" };
  if (decision.bundleHash !== input.bundleHash) return { status: "blocked", code: "CF-DECISION-BUNDLE-MISMATCH" };
  if (decision.operatorDecision !== input.intent.operatorDecision) return { status: "blocked", code: "CF-DECISION-OPERATOR-MISMATCH" };
  return { status: "admitted", code: "CF-DECISION-EXACT" };
}

function verifyReceiptShape(receipt: unknown, input: { now: string; maxAgeMs: number }): { ok: boolean; code: "CF-RECEIPT-MALFORMED" | "CF-RECEIPT-STALE" | "CF-RECEIPT-VALID" } {
  if (typeof receipt !== "object" || receipt === null || Array.isArray(receipt)) return { ok: false, code: "CF-RECEIPT-MALFORMED" };
  const candidate = receipt as Record<string, unknown>;
  if (typeof candidate.receiptId !== "string" || typeof candidate.createdAt !== "string" || typeof candidate.canonicalBytes !== "string" || !Number.isFinite(input.maxAgeMs) || input.maxAgeMs < 0) return { ok: false, code: "CF-RECEIPT-MALFORMED" };
  const createdAt = Date.parse(candidate.createdAt);
  const now = Date.parse(input.now);
  if (!Number.isFinite(createdAt) || !Number.isFinite(now)) return { ok: false, code: "CF-RECEIPT-MALFORMED" };
  try {
    const parsed = JSON.parse(candidate.canonicalBytes) as Record<string, unknown>;
    if (parsed.receiptId !== candidate.receiptId || parsed.createdAt !== candidate.createdAt) return { ok: false, code: "CF-RECEIPT-MALFORMED" };
  } catch {
    return { ok: false, code: "CF-RECEIPT-MALFORMED" };
  }
  return now - createdAt > input.maxAgeMs ? { ok: false, code: "CF-RECEIPT-STALE" } : { ok: true, code: "CF-RECEIPT-VALID" };
}

export function evaluateCccProofGate(input: { extension: "healthy" | "missing" | "degraded"; verifierResult?: "pass" | "fail"; registryComplete: boolean; plantedDefect: boolean; workerClaim?: "green"; receipt?: unknown; now: string; maxReceiptAgeMs: number; expectedProofBytes?: string }): Admission {
  if (input.extension === "missing") return { status: "blocked", code: "CF-EXTENSION-MISSING" };
  if (input.extension === "degraded") return { status: "blocked", code: "CF-EXTENSION-DEGRADED" };
  if (input.plantedDefect) return { status: "blocked", code: "CF-PLANTED-DEFECT" };
  if (input.workerClaim === "green" && input.verifierResult !== "pass") return { status: "blocked", code: "CF-WORKER-FALSE-GREEN" };
  if (input.verifierResult === undefined) return { status: "blocked", code: "CF-VERIFIER-MISSING" };
  if (input.verifierResult !== "pass") return { status: "blocked", code: "CF-VERIFIER-FAILED" };
  if (!input.registryComplete) return { status: "blocked", code: "CF-REGISTRY-INCOMPLETE" };
  const receipt = verifyReceiptShape(input.receipt, { now: input.now, maxAgeMs: input.maxReceiptAgeMs });
  if (!receipt.ok) return { status: "blocked", code: receipt.code };
  if (input.expectedProofBytes !== undefined && (input.receipt as { canonicalBytes: string }).canonicalBytes !== input.expectedProofBytes) return { status: "blocked", code: "CF-PROOF-DISAGREEMENT" };
  return { status: "admitted", code: "CF-PROOF-VERIFIED" };
}
