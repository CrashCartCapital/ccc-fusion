export type IntegrationIntent = Readonly<{
  identity: string;
  baseOid: string;
  targetOid: string;
  mutationManifestBytes: string;
}>;

export type IntegrationReceipt = Readonly<{
  identity: string;
  bytes: string;
}>;

export type ReconciliationInput = Readonly<{
  intent: IntegrationIntent;
  observed: Readonly<{
    headOid: string;
    toolCompleted?: boolean;
    receipt?: IntegrationReceipt;
    rollback?: Readonly<{ priorHeadOid: string; manifestBytes: string }>;
  }>;
}>;

export type ReconciliationResult = Readonly<{
  status: "blocked" | "parked" | "recognized" | "idempotent";
  code:
    | "CF-RECONCILE-MALFORMED"
    | "CF-RECONCILE-STALE-HEAD"
    | "CF-RECONCILE-POST-TOOL-PRE-RECEIPT"
    | "CF-RECONCILE-POST-REF-UPDATE"
    | "CF-RECONCILE-IDEMPOTENT"
    | "CF-RECONCILE-RECEIPT-COLLISION"
    | "CF-RECONCILE-ROLLBACK-EXACT"
    | "CF-RECONCILE-ROLLBACK-MISMATCH"
    | "CF-RECONCILE-DIVERGENCE";
  replay: "not-issued" | "never-without-evidence";
  updateRef: false;
  policyBytes: string;
}>;

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isInput(value: unknown): value is ReconciliationInput {
  if (value === null || typeof value !== "object") return false;
  const input = value as Record<string, unknown>;
  const intent = input.intent as Record<string, unknown> | null;
  const observed = input.observed as Record<string, unknown> | null;
  if (intent === null || typeof intent !== "object" || observed === null || typeof observed !== "object") return false;
  if (![intent.identity, intent.baseOid, intent.targetOid, intent.mutationManifestBytes, observed.headOid].every(isString)) return false;
  if (observed.toolCompleted !== undefined && typeof observed.toolCompleted !== "boolean") return false;
  if (observed.receipt !== undefined) {
    const receipt = observed.receipt as Record<string, unknown> | null;
    if (receipt === null || typeof receipt !== "object" || !isString(receipt.identity) || !isString(receipt.bytes)) return false;
  }
  if (observed.rollback !== undefined) {
    const rollback = observed.rollback as Record<string, unknown> | null;
    if (rollback === null || typeof rollback !== "object" || !isString(rollback.priorHeadOid) || !isString(rollback.manifestBytes)) return false;
  }
  return true;
}

function policyBytes(code: ReconciliationResult["code"], input: ReconciliationInput | undefined): string {
  return JSON.stringify({
    schema: "ccc-integration-reconciliation",
    version: 1,
    code,
    identity: input?.intent.identity ?? null,
    baseOid: input?.intent.baseOid ?? null,
    targetOid: input?.intent.targetOid ?? null,
    observedHeadOid: input?.observed.headOid ?? null,
  });
}

function result(
  status: ReconciliationResult["status"],
  code: ReconciliationResult["code"],
  input?: ReconciliationInput,
): ReconciliationResult {
  return {
    status,
    code,
    replay: code === "CF-RECONCILE-POST-TOOL-PRE-RECEIPT" ? "never-without-evidence" : "not-issued",
    updateRef: false,
    policyBytes: policyBytes(code, input),
  };
}

export function reconcileInterruptedIntegration(input: unknown): ReconciliationResult {
  if (!isInput(input)) return result("blocked", "CF-RECONCILE-MALFORMED");
  const { intent, observed } = input;

  if (observed.rollback !== undefined) {
    if (observed.headOid === intent.baseOid
      && observed.rollback.priorHeadOid === intent.baseOid
      && observed.rollback.manifestBytes === intent.mutationManifestBytes) {
      return result("recognized", "CF-RECONCILE-ROLLBACK-EXACT", input);
    }
    return result("blocked", "CF-RECONCILE-ROLLBACK-MISMATCH", input);
  }

  if (observed.receipt !== undefined && observed.receipt.identity === intent.identity) {
    if (observed.receipt.bytes === intent.mutationManifestBytes) {
      return result("idempotent", "CF-RECONCILE-IDEMPOTENT", input);
    }
    return result("blocked", "CF-RECONCILE-RECEIPT-COLLISION", input);
  }

  if (observed.headOid === intent.targetOid) return result("recognized", "CF-RECONCILE-POST-REF-UPDATE", input);
  // FNXC:CCCWave7Reconciliation 2026-07-24-14:49: A completed tool with no durable receipt is parked rather than replayed; replay needs external evidence and is deliberately outside this pure classifier.
  if (observed.headOid === intent.baseOid && observed.toolCompleted === true) {
    return result("parked", "CF-RECONCILE-POST-TOOL-PRE-RECEIPT", input);
  }
  if (observed.headOid !== intent.baseOid) return result("blocked", "CF-RECONCILE-STALE-HEAD", input);
  return result("blocked", "CF-RECONCILE-DIVERGENCE", input);
}
