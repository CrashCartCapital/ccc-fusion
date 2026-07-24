import { describe, expect, it } from "vitest";
import type { CccPrdSemanticBundle } from "../ccc-prd/types.js";
import * as campaignModule from "../ccc-campaign/contract.js";

type CampaignApi = {
  createCampaignReceipt(input: {
    receiptId: string;
    campaignId: string;
    runId: string;
    receiptKind: "proof" | "decision" | "verification";
    bundle: CccPrdSemanticBundle;
    createdAt: string;
    payload?: Record<string, unknown>;
  }): { receiptId: string; canonicalBytes: string; createdAt: string };
  admitCampaignReceipt(existing: readonly { receiptId: string; canonicalBytes: string }[], candidate: { receiptId: string; canonicalBytes: string }): { status: "accepted" | "idempotent" | "conflict"; code: string };
  verifyCampaignReceipt(receipt: unknown, input: { now: string; maxAgeMs: number }): { ok: boolean; code: string };
  foldOperatorSnapshot(receipts: readonly { receiptId: string; canonicalBytes: string }[]): { ok: boolean; snapshot?: { canonicalBytes: string }; code: string };
};

const campaign = campaignModule as unknown as CampaignApi;

function bundle(): CccPrdSemanticBundle {
  return {
    kind: "bundle",
    schema: "ccc-prd.packet.v1",
    sourceHash: "source-sha",
    bundleHash: "bundle-sha",
    sources: [{ path: "PRD.md", sha256: "source-sha", span: { path: "PRD.md", line: 1, column: 1 } }],
    requirements: [{ id: "CF-016", text: "drift", acceptance: "reject", span: { path: "PRD.md", line: 2, column: 1 }, proofs: [{ id: "proof-1", command: "pnpm test", span: { path: "PRD.md", line: 3, column: 1 } }] }],
    protectedActions: [],
  };
}

function receipt(receiptId: string, payload: Record<string, unknown> = { z: 1, a: 2 }) {
  return campaign.createCampaignReceipt({ receiptId, campaignId: "campaign-1", runId: "run-1", receiptKind: "proof", bundle: bundle(), createdAt: "2026-07-24T00:00:00.000Z", payload });
}

describe("CCC Wave 6 speculative campaign contract", () => {
  it("CF-016 canonical bytes are independent of insertion order", () => {
    expect(receipt("receipt-1", { z: 1, a: { y: 2, b: 3 } }).canonicalBytes).toBe(receipt("receipt-1", { a: { b: 3, y: 2 }, z: 1 }).canonicalBytes);
  });

  it("CF-016 same identity and bytes are idempotent while changed bytes conflict", () => {
    const first = receipt("receipt-1");
    expect(campaign.admitCampaignReceipt([], first)).toMatchObject({ status: "accepted", code: "CF-RECEIPT-ACCEPTED" });
    expect(campaign.admitCampaignReceipt([first], first)).toMatchObject({ status: "idempotent", code: "CF-RECEIPT-IDEMPOTENT" });
    expect(campaign.admitCampaignReceipt([first], receipt("receipt-1", { changed: true }))).toMatchObject({ status: "conflict", code: "CF-RECEIPT-COLLISION" });
  });

  it("CF-016 rejects malformed and stale campaign receipts", () => {
    expect(campaign.verifyCampaignReceipt({ receiptId: "missing-bytes" }, { now: "2026-07-24T00:00:00.000Z", maxAgeMs: 1_000 })).toMatchObject({ ok: false, code: "CF-RECEIPT-MALFORMED" });
    expect(campaign.verifyCampaignReceipt(receipt("receipt-1"), { now: "2026-07-24T00:00:02.000Z", maxAgeMs: 1_000 })).toMatchObject({ ok: false, code: "CF-RECEIPT-STALE" });
  });

  it("CF-016 rejects duplicate proof identity with different canonical bytes", () => {
    const first = receipt("proof-identity", { proofId: "proof-1", result: "pass" });
    const duplicate = receipt("proof-identity", { proofId: "proof-1", result: "different" });
    expect(campaign.admitCampaignReceipt([first], duplicate)).toMatchObject({ status: "conflict", code: "CF-RECEIPT-COLLISION" });
  });

  it("CF-016 folds operator snapshots deterministically without mutating input", () => {
    const first = receipt("receipt-a", { proof: "a" });
    const second = receipt("receipt-b", { proof: "b" });
    const input = [second, first];
    const before = structuredClone(input);
    expect(campaign.foldOperatorSnapshot(input)).toMatchObject({ ok: true });
    expect(campaign.foldOperatorSnapshot([first, second])).toMatchObject({ ok: true, snapshot: { canonicalBytes: campaign.foldOperatorSnapshot(input).snapshot?.canonicalBytes } });
    expect(input).toEqual(before);
  });

  it("CF-016 ordinary unrelated input has no side effect", () => {
    const unrelated = { ordinary: { nested: true } };
    const before = structuredClone(unrelated);
    expect(campaign.verifyCampaignReceipt(unrelated, { now: "2026-07-24T00:00:00.000Z", maxAgeMs: 1_000 })).toMatchObject({ ok: false, code: "CF-RECEIPT-MALFORMED" });
    expect(unrelated).toEqual(before);
  });
});
