import { describe, expect, it } from "vitest";
import * as reconciliation from "../ccc-integration/reconciliation.js";

type ReconciliationApi = {
  reconcileInterruptedIntegration(input: unknown): { status: string; code: string; replay: string; updateRef: boolean };
};

const api = reconciliation as unknown as ReconciliationApi;

const baseIntent = {
  identity: "campaign-7/merge-1",
  baseOid: "base-oid",
  targetOid: "target-oid",
  mutationManifestBytes: "manifest-v1",
};

describe("CCC Wave 7 speculative interruption reconciliation policy", () => {
  it("CF-017 blocks a stale head", () => {
    expect(api.reconcileInterruptedIntegration({ intent: baseIntent, observed: { headOid: "foreign-oid" } }))
      .toMatchObject({ status: "blocked", code: "CF-RECONCILE-STALE-HEAD", updateRef: false });
  });

  it("CF-017 parks post-tool/pre-receipt death and never recommends replay without evidence", () => {
    expect(api.reconcileInterruptedIntegration({
      intent: baseIntent,
      observed: { headOid: "base-oid", toolCompleted: true },
    })).toMatchObject({ status: "parked", code: "CF-RECONCILE-POST-TOOL-PRE-RECEIPT", replay: "never-without-evidence", updateRef: false });
  });

  it("CF-017 recognizes post-ref-update death at the exact target without a second update", () => {
    expect(api.reconcileInterruptedIntegration({
      intent: baseIntent,
      observed: { headOid: "target-oid" },
    })).toMatchObject({ status: "recognized", code: "CF-RECONCILE-POST-REF-UPDATE", updateRef: false });
  });

  it("CF-017 treats a matching duplicate receipt as idempotent and conflicting bytes as blocked", () => {
    const idempotent = api.reconcileInterruptedIntegration({
      intent: baseIntent,
      observed: { headOid: "base-oid", receipt: { identity: "campaign-7/merge-1", bytes: "manifest-v1" } },
    });
    const conflict = api.reconcileInterruptedIntegration({
      intent: baseIntent,
      observed: { headOid: "base-oid", receipt: { identity: "campaign-7/merge-1", bytes: "manifest-v2" } },
    });

    expect(idempotent).toMatchObject({ status: "idempotent", code: "CF-RECONCILE-IDEMPOTENT" });
    expect(conflict).toMatchObject({ status: "blocked", code: "CF-RECONCILE-RECEIPT-COLLISION" });
  });

  it("CF-017 recognizes only an exact rollback with the prior head and expected manifest", () => {
    const exact = api.reconcileInterruptedIntegration({
      intent: baseIntent,
      observed: { headOid: "base-oid", rollback: { priorHeadOid: "base-oid", manifestBytes: "manifest-v1" } },
    });
    const wrong = api.reconcileInterruptedIntegration({
      intent: baseIntent,
      observed: { headOid: "base-oid", rollback: { priorHeadOid: "wrong-oid", manifestBytes: "manifest-v1" } },
    });

    expect(exact).toMatchObject({ status: "recognized", code: "CF-RECONCILE-ROLLBACK-EXACT", updateRef: false });
    expect(wrong).toMatchObject({ status: "blocked", code: "CF-RECONCILE-ROLLBACK-MISMATCH" });
  });

  it("CF-017 blocks unexplained divergence", () => {
    expect(api.reconcileInterruptedIntegration({
      intent: baseIntent,
      observed: { headOid: "base-oid" },
    })).toMatchObject({ status: "blocked", code: "CF-RECONCILE-DIVERGENCE", updateRef: false });
  });
});
