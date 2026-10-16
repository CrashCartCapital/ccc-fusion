import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { CCC_PLANNING_BUDGET_POLICY_V1, CCC_PLANNING_SOURCE_POLICY_I2, canonicalCccPrdJson,
  computeCccPlanningAuthorityReceiptDigest, cccPlanningRunId, cccPlanningSourcePolicySha256, CccPlanningRefusal,
  type AsyncDataLayer, type CccPlanningLiveAuthorityReceiptV1, type CccPlanningRunCustody, type CustomProvider } from "@fusion/core";
import { startCccPlanningRun, type CccPlanningG0Deps, type CccPlanningStartInput } from "../ccc-planning/g0.js";

const NOW = "2026-10-16T00:00:00.000Z";
const HASH = "a".repeat(64);
const REQUEST = "Add a button that shows the current task status.\n";
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const encode = (text: string) => new TextEncoder().encode(text);

function fixture(change?: (receipt: Record<string, unknown>) => void, request = REQUEST) {
  const body: Record<string, unknown> = {
    schema: "ccc-planning.live-authority-receipt.v1", receiptId: "receipt-cl2-test", issuedAt: NOW, notBefore: NOW,
    expiresAt: "2026-10-19T00:00:00.000Z", operator: { actorId: "ryan", actorName: "Ryan" }, project: { projectId: "project-1" },
    target: { class: "owned_disposable", scratchRoot: "/tmp/cl2-test", repositoryRealpath: "/tmp/cl2-test/target", baseCommit: "b".repeat(40),
      baseTree: "c".repeat(40), ownershipMarker: { path: "/tmp/cl2-test/owner.json", sha256: HASH }, remotes: [], admittedFusionPaths: ["proof/**"] },
    request: { sha256: sha(request), byteLength: encode(request).byteLength }, mode: "spec", profile: "full-v2", budgetProfile: "standard",
    budgetPolicyVersion: CCC_PLANNING_BUDGET_POLICY_V1.policyVersion, largeAuthorized: false,
    phaseCallCaps: { planning: 1536, implementation: 0, reviewProof: 0 }, deadlineAt: "2026-10-16T12:00:00.000Z",
    models: { glm53: "glm/glm-5.3", glm53Flash: "glm/glm-5.3-flash", minimaxM3: "minimax/MiniMax-M3" },
    omniRoute: { baseUrl: "http://127.0.0.1:12345/v1", receiptAdapterId: "terminal-route-sse-comments.v1",
      providerIds: { glm53: "glm", glm53Flash: "flash", minimaxM3: "m3" } },
    quota: { accounting: "subscription_unknown", meteredFallback: "forbidden" }, escalation: "forbidden", permittedProtectedActions: [],
    sourceToolPolicy: { policyId: CCC_PLANNING_SOURCE_POLICY_I2.policyId, sha256: cccPlanningSourcePolicySha256() },
    runtime: { installedRuntimeReceiptSha256: HASH, packageVersion: "1.0.0", distManifestSha256: HASH },
  };
  change?.(body);
  const receipt = { ...body, operatorConfirmation: computeCccPlanningAuthorityReceiptDigest(body as unknown as CccPlanningLiveAuthorityReceiptV1) } as CccPlanningLiveAuthorityReceiptV1;
  const input: CccPlanningStartInput = { projectId: "project-1", requestBytes: encode(request), receiptBytes: encode(canonicalCccPrdJson(receipt)),
    confirmAuthority: receipt.operatorConfirmation, mode: "spec", budgetProfile: receipt.budgetProfile, actor: "Ryan" };
  const events: string[] = [];
  let admitted: CccPlanningRunCustody | null = null;
  const providers = Object.entries(receipt.omniRoute.providerIds).map(([slot, id]) => ({ id, name: id,
    baseUrl: receipt.omniRoute.baseUrl, apiType: "openai-compatible", modelSync: "disabled", models: [{ id: receipt.models[slot as keyof typeof receipt.models], name: id }] })) as CustomProvider[];
  const deps: CccPlanningG0Deps = {
    now: () => NOW,
    runtimeIdentity: vi.fn(async () => { events.push("runtime"); return { ...receipt.runtime, keepaliveModelSource: "fusion-receipt-adapter" }; }),
    providers: vi.fn(async () => { events.push("providers"); return providers; }),
    openProject: vi.fn(async () => { events.push("open"); return { layer: { projectId: "project-1" } as AsyncDataLayer,
      projectPath: "/tmp/cl2-test/target", close: async () => { events.push("close"); } }; }),
    assertTarget: vi.fn(async () => { events.push("target"); }), qualify: vi.fn(async () => { events.push("qualify"); }),
    findRun: vi.fn(async () => admitted),
    admit: vi.fn(async (_layer, admission) => { events.push("admit"); admitted = { kind: "planning", projectId: admission.projectId,
      runId: cccPlanningRunId({ projectId: admission.projectId, requestDigest: admission.request.sha256, receiptSha256: admission.receiptSha256 }), planningTaskId: "FN-1", revision: 1, state: "admitted", mode: admission.mode,
      budgetProfile: admission.budgetProfile, deadlineAt: admission.grant.deadlineAt, grantDigest: HASH, controlSeq: 0, importId: null,
      runtimeDistManifestSha256: HASH }; return admitted; }),
  };
  return { input, deps, events, receipt, providers };
}

describe("CL2 G0 admission", () => {
  it("admits fourteen planning nodes and replays the identical run after read-only qualification without another write", async () => {
    const h = fixture();
    const first = await startCccPlanningRun(h.input, h.deps);
    const second = await startCccPlanningRun(h.input, h.deps);
    expect(first).toMatchObject({ revision: 1, state: "admitted", stateCode: null, plannedPlanningNodes: 14, policyDigest: expect.stringMatching(/^[a-f0-9]{64}$/u) });
    expect(second).toEqual(first);
    expect(h.deps.admit).toHaveBeenCalledTimes(1);
    expect(h.deps.qualify).toHaveBeenCalledTimes(2);
    expect(h.events).toEqual(["runtime", "providers", "qualify", "open", "target", "admit", "close", "runtime", "providers", "qualify", "open", "close"]);
  });

  it.each([
    ["receipt", (r: Record<string, unknown>) => { r.extra = true; }, "CCC_PLANNING_AUTHORITY_RECEIPT_INVALID"],
    ["expiry", (r: Record<string, unknown>) => { r.issuedAt = "2026-10-14T00:00:00.000Z"; r.notBefore = r.issuedAt; r.expiresAt = "2026-10-15T00:00:00.000Z"; r.deadlineAt = r.expiresAt; }, "CCC_PLANNING_AUTHORITY_RECEIPT_EXPIRED"],
    ["floating model", (r: Record<string, unknown>) => { (r.models as Record<string, unknown>).glm53 = "glm/glm-5.3-latest"; }, "CCC_PLANNING_REJECTED_MODEL_IDENTITY"],
    ["caps", (r: Record<string, unknown>) => { (r.phaseCallCaps as Record<string, unknown>).planning = 1; }, "CCC_PLANNING_BUDGET_POLICY_MISMATCH"],
    ["large", (r: Record<string, unknown>) => { r.budgetProfile = "large"; r.phaseCallCaps = { planning: 6144, implementation: 0, reviewProof: 0 }; r.deadlineAt = "2026-10-18T00:00:00.000Z"; }, "CCC_PLANNING_LARGE_NOT_AUTHORIZED"],
    ["source policy", (r: Record<string, unknown>) => { (r.sourceToolPolicy as Record<string, unknown>).sha256 = "f".repeat(64); }, "CCC_PLANNING_SOURCE_POLICY_MISMATCH"],
    ["deadline", (r: Record<string, unknown>) => { r.deadlineAt = "2026-10-16T01:00:00.000Z"; }, "CCC_PLANNING_PLANNING_FIT_INSUFFICIENT"],
    ["endpoint", (r: Record<string, unknown>) => { (r.omniRoute as Record<string, unknown>).baseUrl = "https://example.com/v1"; }, "CCC_PLANNING_ENDPOINT_NOT_LOOPBACK"],
  ])("refuses %s before project open, qualification or admission", async (_name, change, code) => {
    const h = fixture(change);
    await expect(startCccPlanningRun(h.input, h.deps)).rejects.toMatchObject({ code });
    expect(h.deps.openProject).not.toHaveBeenCalled(); expect(h.deps.qualify).not.toHaveBeenCalled(); expect(h.deps.admit).not.toHaveBeenCalled();
  });

  it("refuses a flipped typed confirmation before any dependency effect", async () => {
    const h = fixture();
    await expect(startCccPlanningRun({ ...h.input, confirmAuthority: "f".repeat(64) }, h.deps)).rejects.toMatchObject({ code: "G0_AUTHORITY_MISMATCH" });
    expect(h.events).toEqual([]);
  });

  it.each([["empty", ""], ["oversized", "a".repeat(131_073)], ["requirement grammar", "### Requirement R1\nDo this"],
    ["AC grammar", "- [AC-1] do this"], ["env path", "Modify src/.ENV.production"], ["agentsecrets path", "Read .agentsecrets/data"],
    ["secrets directory", "Write _SeCrEtS/config"], ["envrc path", "Change .ENVRC"], ["npmrc path", "Update .npmrc"]])("rejects %s request before effects", async (_label, request) => {
    const h = fixture(undefined, request);
    await expect(startCccPlanningRun(h.input, h.deps)).rejects.toMatchObject({ code: request === "" ? "CCC_PLANNING_AUTHORITY_RECEIPT_INVALID" : expect.stringMatching(/^CCC_PLANNING_REQUEST_/u) });
    expect(h.events).toEqual([]);
  });

  it("normalizes line endings and admits the maximum normalized UTF-8 byte length", async () => {
    const h = fixture(undefined, "a\n");
    await expect(startCccPlanningRun({ ...h.input, requestBytes: encode("a\r\n") }, h.deps)).resolves.toMatchObject({ state: "admitted" });
    const max = fixture(undefined, "a".repeat(131_072));
    await expect(startCccPlanningRun(max.input, max.deps)).resolves.toMatchObject({ state: "admitted" });
  });

  it("refuses malformed UTF-8 and mismatched request bytes", async () => {
    const h = fixture();
    await expect(startCccPlanningRun({ ...h.input, requestBytes: new Uint8Array([0xff]) }, h.deps)).rejects.toMatchObject({ code: "CCC_PLANNING_REQUEST_INVALID" });
    await expect(startCccPlanningRun({ ...h.input, requestBytes: encode("different") }, h.deps)).rejects.toMatchObject({ code: "CCC_PLANNING_REQUEST_DIGEST_MISMATCH" });
    expect(h.events).toEqual([]);
  });

  it("refuses NUL request content before opening the store", async () => {
    const h = fixture(undefined, "add\0a button");
    await expect(startCccPlanningRun(h.input, h.deps)).rejects.toMatchObject({ code: "CCC_PLANNING_REQUEST_INVALID" });
    expect(h.deps.openProject).not.toHaveBeenCalled();
  });

  it("refuses runtime and provider drift before target checks and qualification", async () => {
    const runtime = fixture();
    vi.mocked(runtime.deps.runtimeIdentity).mockResolvedValue({ ...runtime.receipt.runtime, distManifestSha256: "f".repeat(64), keepaliveModelSource: "fusion-receipt-adapter" });
    await expect(startCccPlanningRun(runtime.input, runtime.deps)).rejects.toMatchObject({ code: "CCC_PLANNING_RUNTIME_NOT_PERMITTED" });
    const pin = fixture(); pin.providers[0]!.models![0]!.id = "glm/glm-5.3-latest";
    await expect(startCccPlanningRun(pin.input, pin.deps)).rejects.toMatchObject({ code: "CCC_PROVIDER_PIN_DRIFT" });
    expect(runtime.deps.openProject).not.toHaveBeenCalled(); expect(pin.deps.qualify).not.toHaveBeenCalled(); expect(pin.deps.admit).not.toHaveBeenCalled();
  });

  it.each(["target", "qualification", "toolchain"])("refuses %s without admission and releases any opened layer", async (fault) => {
    const h = fixture();
    const code = fault === "target" ? "CCC_PLANNING_TARGET_NOT_DISPOSABLE" : "CCC_PLANNING_CONFINEMENT_UNQUALIFIED";
    const port = fault === "target" ? h.deps.assertTarget : h.deps.qualify;
    vi.mocked(port).mockRejectedValue(new CccPlanningRefusal(code, fault === "toolchain" ? "toolchain-missing:node" : "failed proof"));
    await expect(startCccPlanningRun(h.input, h.deps)).rejects.toMatchObject({ code });
    expect(h.deps.admit).not.toHaveBeenCalled();
    if (fault === "target") expect(h.events.at(-1)).toBe("close");
    else expect(h.deps.openProject).not.toHaveBeenCalled();
  });
});
