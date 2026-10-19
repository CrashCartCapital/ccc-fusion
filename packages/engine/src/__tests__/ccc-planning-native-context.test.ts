import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canonicalCccPrdJson, cccPlanningRunId, CCC_PLANNING_BUDGET_POLICY_V1, CCC_PLANNING_SOURCE_POLICY_I2, computeCccPlanningAuthorityReceiptDigest,
  cccPlanningSourcePolicySha256, listCccPlanningArtifacts, readCccPlanningArtifact, type CccPlanningLiveAuthorityReceiptV1, type CustomProvider } from "@fusion/core";
import { createNativeCccPlanningPinCheck, nativeCccPlanningPins, readNativeCccPlanningAuthority, resolveNativeCccPlanningWriterPolicy } from "../ccc-planning/native-context.js";
vi.mock("@fusion/core", async (original) => ({ ...await original<typeof import("@fusion/core")>(), listCccPlanningArtifacts: vi.fn(), readCccPlanningArtifact: vi.fn() }));
vi.mock("../ccc-planning/g0-native.js", () => ({ resolveNativeCccPlanningQualification: vi.fn(async () => ({ qualification: { receiptSha256: "a".repeat(64), profileTemplateSha256: "b".repeat(64), osBuild: "fixture" }, limits: {} })) }));

const models = { glm53: "glm/glm-5.3", glm53Flash: "glm/glm-5.3-flash", minimaxM3: "minimax/MiniMax-M3" } as const;
const providerIds = { glm53: "ccc-glm", glm53Flash: "ccc-flash", minimaxM3: "ccc-m3" };
const receipt = { models, omniRoute: { baseUrl: "http://127.0.0.1:12345/v1", providerIds } } as CccPlanningLiveAuthorityReceiptV1;
const providers = (): CustomProvider[] => Object.entries(models).map(([slot, id]) => ({ id: providerIds[slot as keyof typeof models],
  name: slot, apiType: "openai-compatible", baseUrl: receipt.omniRoute.baseUrl, modelSync: "disabled", models: [{ id, name: id }] }));
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
function authorityFixture() {
  const body = { schema: "ccc-planning.live-authority-receipt.v1", receiptId: "receipt-wr-test", issuedAt: "2026-10-16T00:00:00.000Z", notBefore: "2026-10-16T00:00:00.000Z",
    expiresAt: "2026-10-19T00:00:00.000Z", operator: { actorId: "ryan", actorName: "Ryan" }, project: { projectId: "project-wr" },
    target: { class: "owned_disposable", scratchRoot: "/tmp/wr", repositoryRealpath: "/tmp/wr/target", baseCommit: "b".repeat(40), baseTree: "c".repeat(40),
      ownershipMarker: { path: "/tmp/wr/owner.json", sha256: "a".repeat(64) }, remotes: [], admittedFusionPaths: ["proof/**"] },
    request: { sha256: sha("request"), byteLength: 7 }, mode: "build", profile: "full-v2", budgetProfile: "standard",
    budgetPolicyVersion: CCC_PLANNING_BUDGET_POLICY_V1.policyVersion, largeAuthorized: false,
    phaseCallCaps: { planning: 1536, implementation: 3072, reviewProof: 1536 }, deadlineAt: "2026-10-18T00:00:00.000Z", models,
    omniRoute: { ...receipt.omniRoute, receiptAdapterId: "terminal-route-sse-comments.v1" }, quota: { accounting: "subscription_unknown", meteredFallback: "forbidden" },
    escalation: "forbidden", permittedProtectedActions: [{ kind: "live_execution", release: "controller_within_receipt" }],
    sourceToolPolicy: { policyId: CCC_PLANNING_SOURCE_POLICY_I2.policyId, sha256: cccPlanningSourcePolicySha256() },
    runtime: { installedRuntimeReceiptSha256: "a".repeat(64), packageVersion: "1.0.0", distManifestSha256: "a".repeat(64) } };
  const authority = { ...body, operatorConfirmation: computeCccPlanningAuthorityReceiptDigest(body as unknown as CccPlanningLiveAuthorityReceiptV1) } as CccPlanningLiveAuthorityReceiptV1;
  const text = canonicalCccPrdJson(authority);
  const run = { kind: "planning", projectId: body.project.projectId, runId: cccPlanningRunId({ projectId: body.project.projectId, requestDigest: body.request.sha256, receiptSha256: sha(text) }),
    planningTaskId: "FN-WR", revision: 2, state: "building", mode: "build", budgetProfile: "standard", runtimeDistManifestSha256: body.runtime.distManifestSha256, deadlineAt: body.deadlineAt };
  const records = [{ key: "cccplan-r001-admission-authority-v01", envelope: { artifactKey: "cccplan-r001-admission-authority-v01", inputs: [], runId: run.runId, runRevision: 1, stageId: "admission", kind: "authority_receipt", status: "complete", outputDigest: sha(text), producer: { kind: "controller", roleId: "controller" } } }];
  vi.mocked(listCccPlanningArtifacts).mockResolvedValue(records as never);
  vi.mocked(readCccPlanningArtifact).mockResolvedValue({ record: records[0], text } as never);
  return { authority, text, run, records, layer: { projectId: run.projectId } as never };
}

describe("native planning provider custody", () => {
  // FNXC:NativeCustodyFixtureClock 2026-10-19-11:09: Validate the dated fixture during its admitted window; separately advance past expiry to prove real expiry enforcement stays intact.
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-10-16T12:00:00.000Z")); });
  afterEach(() => vi.useRealTimers());
  it("binds all three approved settings entries and refuses later byte drift", () => {
    const entries = providers();
    const pins = nativeCccPlanningPins(entries, receipt);
    expect(pins.map((p) => p.modelId).sort()).toEqual(Object.values(models).sort());
    const check = createNativeCccPlanningPinCheck(pins);
    expect(() => check(entries)).not.toThrow();
    const changed = structuredClone(entries); changed[0]!.name = "changed";
    expect(() => check(changed)).toThrow("CCC_PROVIDER_PIN_DRIFT");
  });
  it("refuses combos, duplicate providers, billing keys and a different loopback endpoint", () => {
    for (const mutate of [
      (p: CustomProvider[]) => { p[0]!.models![0]!.id = "combo/planning"; },
      (p: CustomProvider[]) => { p.push(p[0]!); },
      (p: CustomProvider[]) => { p[0]!.apiKey = "test-only-placeholder"; },
      (p: CustomProvider[]) => { p[0]!.baseUrl = "http://127.0.0.1:12346/v1"; },
    ]) {
      const entries = providers(); mutate(entries);
      expect(() => nativeCccPlanningPins(entries, receipt)).toThrow();
    }
  });
  it("loads immutable A1 after an answer revision and refuses a mismatched run identity or changed receipt bytes", async () => {
    const f = authorityFixture();
    expect(await readNativeCccPlanningAuthority({ layer: f.layer, run: f.run })).toEqual(f.authority);
    await expect(readNativeCccPlanningAuthority({ layer: f.layer, run: { ...f.run, runId: `ccc-plan:${"e".repeat(24)}` } })).rejects.toThrow();
    vi.mocked(readCccPlanningArtifact).mockResolvedValue({ record: f.records[0], text: `${f.text} ` } as never);
    await expect(readNativeCccPlanningAuthority({ layer: f.layer, run: f.run })).rejects.toThrow();
    vi.mocked(readCccPlanningArtifact).mockResolvedValue({ record: f.records[0], text: f.text } as never);
    vi.setSystemTime(new Date(Date.parse(f.authority.expiresAt) + 1));
    await expect(readNativeCccPlanningAuthority({ layer: f.layer, run: f.run })).rejects.toThrow("CCC_PLANNING_AUTHORITY_RECEIPT_EXPIRED");
  });
  it("uses the persisted writer preflight pin and refuses changed settings instead of trusting a new digest", async () => {
    const f = authorityFixture();
    const entries = providers();
    const preflight = { schema: "ccc-tool-fidelity.v1", piVersion: "0.81.1", passed: true, lineages: [{ lineageId: "preflight:writer", providerId: providerIds.glm53Flash,
      modelId: models.glm53Flash, settingsEntrySha256: nativeCccPlanningPins(entries, f.authority).find((p) => p.modelId === models.glm53Flash)!.settingsEntrySha256 }] };
    const text = canonicalCccPrdJson(preflight);
    const record = { key: "cccplan-r002-preflight-receipt-v01", envelope: { artifactKey: "cccplan-r002-preflight-receipt-v01", inputs: [], runId: f.run.runId, runRevision: 2, stageId: "preflight", kind: "tool_fidelity_receipt", status: "complete", outputDigest: sha(text), producer: { kind: "controller", roleId: "controller" } } };
    vi.mocked(listCccPlanningArtifacts).mockResolvedValue([...f.records, record] as never);
    vi.mocked(readCccPlanningArtifact).mockImplementation(async (_layer, _task, key) => ({ record: key === record.key ? record : f.records[0], text: key === record.key ? text : f.text }) as never);
    const store = { getSettings: vi.fn(async () => ({ customProviders: entries })) };
    const policy = await resolveNativeCccPlanningWriterPolicy({ layer: f.layer, store, run: f.run });
    expect(policy?.shell.qualification.receiptSha256).toBe("a".repeat(64));
    entries[1]!.name = "changed after preflight";
    await expect(resolveNativeCccPlanningWriterPolicy({ layer: f.layer, store, run: f.run })).rejects.toThrow("CCC_PROVIDER_PIN_DRIFT");
  });
});
