import { describe, expect, it } from "vitest";
import * as proofModule from "../ccc-proof/gate.js";

type ProofApi = {
  evaluateCccProofGate(input: { extension: "healthy" | "missing" | "degraded"; verifierResult?: "pass" | "fail"; registryComplete: boolean; plantedDefect: boolean; workerClaim?: "green"; receipt?: unknown; now: string; maxReceiptAgeMs: number; expectedProofBytes?: string }): { status: "admitted" | "blocked"; code: string };
  admitProtectedAction(input: { intent: { kind: string; target: string; operatorDecision: string; requiresOperatorDecision: true }; packetHash: string; bundleHash: string; now: string; decisionReceipt?: unknown; consumedDecisionIds?: readonly string[] }): { status: "admitted" | "blocked"; code: string };
};
const proof = proofModule as unknown as ProofApi;

function receipt() {
  const createdAt = "2026-07-24T00:00:00.000Z";
  return { receiptId: "proof-receipt", createdAt, canonicalBytes: JSON.stringify({ createdAt, receiptId: "proof-receipt" }) };
}

function intent(kind: string, target: string, operatorDecision: string) {
  return { kind, target, operatorDecision, requiresOperatorDecision: true };
}

describe("CCC Wave 6 speculative fail-closed proof gate", () => {
  it.each([
    [{ extension: "missing", verifierResult: "pass", registryComplete: true, plantedDefect: false }, "CF-EXTENSION-MISSING"],
    [{ extension: "degraded", verifierResult: "pass", registryComplete: true, plantedDefect: false }, "CF-EXTENSION-DEGRADED"],
    [{ extension: "healthy", registryComplete: true, plantedDefect: false }, "CF-VERIFIER-MISSING"],
    [{ extension: "healthy", verifierResult: "pass", registryComplete: true, plantedDefect: true }, "CF-PLANTED-DEFECT"],
    [{ extension: "healthy", verifierResult: "fail", registryComplete: true, plantedDefect: false, workerClaim: "green" }, "CF-WORKER-FALSE-GREEN"],
    [{ extension: "healthy", verifierResult: "pass", registryComplete: false, plantedDefect: false }, "CF-REGISTRY-INCOMPLETE"],
  ])("CF-016 blocks %s", (input, code) => {
    expect(proof.evaluateCccProofGate({ ...input, receipt: receipt(), now: "2026-07-24T00:00:00.000Z", maxReceiptAgeMs: 1_000_000 })).toMatchObject({ status: "blocked", code });
  });

  it("CF-016 blocks malformed, stale, and disagreeing proof receipts", () => {
    const base = { extension: "healthy" as const, verifierResult: "pass" as const, registryComplete: true, plantedDefect: false, now: "2026-07-24T00:00:00.000Z", maxReceiptAgeMs: 1_000 };
    expect(proof.evaluateCccProofGate({ ...base, receipt: { bogus: true } })).toMatchObject({ status: "blocked", code: "CF-RECEIPT-MALFORMED" });
    expect(proof.evaluateCccProofGate({ ...base, receipt: receipt(), now: "2026-07-24T00:00:02.000Z" })).toMatchObject({ status: "blocked", code: "CF-RECEIPT-STALE" });
    expect(proof.evaluateCccProofGate({ ...base, receipt: receipt(), expectedProofBytes: "different" })).toMatchObject({ status: "blocked", code: "CF-PROOF-DISAGREEMENT" });
  });

  it.each([
    [intent("promotion", "sru://candidate", "approve_promotion")],
    [intent("live_execution", "ducklake://live", "approve_live_execution")],
    [intent("deletion", "ducklake://table", "approve_deletion")],
  ])("CF-016 rejects protected action without an exact decision receipt", (protectedIntent) => {
    expect(proof.admitProtectedAction({ intent: protectedIntent, packetHash: "packet-a", bundleHash: "bundle-sha", now: "2026-07-24T00:00:00.000Z" })).toMatchObject({ status: "blocked", code: "CF-DECISION-MISSING" });
  });

  it("CF-016 admits only one exact action target packet decision and rejects replay or substitution", () => {
    const protectedIntent = intent("promotion", "sru://candidate", "approve_promotion");
    const decision = { schema: "ccc-campaign.decision.v1", decisionId: "decision-1", kind: "promotion", target: "sru://candidate", packetHash: "packet-a", bundleHash: "bundle-sha", operatorDecision: "approve_promotion", createdAt: "2026-07-24T00:00:00.000Z", expiresAt: "2026-07-24T01:00:00.000Z" };
    const base = { intent: protectedIntent, packetHash: "packet-a", bundleHash: "bundle-sha", now: "2026-07-24T00:30:00.000Z", decisionReceipt: decision };
    expect(proof.admitProtectedAction(base)).toMatchObject({ status: "admitted", code: "CF-DECISION-EXACT" });
    expect(proof.admitProtectedAction({ ...base, packetHash: "packet-b" })).toMatchObject({ status: "blocked", code: "CF-DECISION-PACKET-MISMATCH" });
    expect(proof.admitProtectedAction({ ...base, intent: intent("promotion", "sru://other", "approve_promotion") })).toMatchObject({ status: "blocked", code: "CF-DECISION-TARGET-MISMATCH" });
    expect(proof.admitProtectedAction({ ...base, consumedDecisionIds: ["decision-1"] })).toMatchObject({ status: "blocked", code: "CF-DECISION-REPLAY" });
    expect(proof.admitProtectedAction({ ...base, now: "2026-07-24T02:00:00.000Z" })).toMatchObject({ status: "blocked", code: "CF-DECISION-STALE" });
  });
});
