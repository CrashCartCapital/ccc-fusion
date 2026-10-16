import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { canonicalCccPrdJson, cccPlanningSourcePolicySha256, computeCccPlanningAuthorityReceiptDigest,
  CCC_PLANNING_BUDGET_POLICY_V1, CCC_PLANNING_SOURCE_POLICY_I2, drizzleSql as sql,
  type CccPlanningLiveAuthorityReceiptV1, type CustomProvider } from "@fusion/core";
import { createSharedPgTaskStoreTestHarness, pgDescribe } from "../../../core/src/__test-utils__/pg-test-harness.js";
import { startCccPlanningRun, type CccPlanningG0Deps, type CccPlanningStartInput } from "../ccc-planning/g0.js";

const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const encode = (text: string) => new TextEncoder().encode(text);
pgDescribe("CL2 G0 PostgreSQL admission", () => {
  const h = createSharedPgTaskStoreTestHarness({ prefix: "fusion_ccc_g0" });
  beforeAll(h.beforeAll); beforeEach(h.beforeEach); afterAll(h.afterAll);
  function fixture() {
    const now = new Date().toISOString();
    const request = "Add a button that shows task status.\n";
    const projectId = h.layer().projectId?.trim() || "__legacy_unscoped__";
    const runtime = { installedRuntimeReceiptSha256: sha("runtime"), packageVersion: "test", distManifestSha256: sha("dist") };
    const base = h.rootDir();
    const body: Omit<CccPlanningLiveAuthorityReceiptV1, "operatorConfirmation"> = {
      schema: "ccc-planning.live-authority-receipt.v1", receiptId: "cl2-native-pg", issuedAt: now, notBefore: now,
      expiresAt: new Date(Date.now() + 172_800_000).toISOString(), operator: { actorId: "test", actorName: "Test" }, project: { projectId },
      target: { class: "owned_disposable", scratchRoot: base, repositoryRealpath: `${base}/target`, baseCommit: "b".repeat(40), baseTree: "c".repeat(40),
        ownershipMarker: { path: `${base}/owner.json`, sha256: sha("owner") }, remotes: [], admittedFusionPaths: ["proof/**"] },
      request: { sha256: sha(request), byteLength: encode(request).byteLength }, mode: "spec", profile: "full-v2", budgetProfile: "standard",
      budgetPolicyVersion: CCC_PLANNING_BUDGET_POLICY_V1.policyVersion, largeAuthorized: false,
      phaseCallCaps: { planning: 1536, implementation: 0, reviewProof: 0 }, deadlineAt: new Date(Date.now() + 43_200_000).toISOString(),
      models: { glm53: "glm/glm-5.3", glm53Flash: "glm/glm-5.3-flash", minimaxM3: "minimax/MiniMax-M3" },
      omniRoute: { baseUrl: "http://127.0.0.1:12345/v1", receiptAdapterId: "terminal-route-sse-comments.v1", providerIds: { glm53: "glm", glm53Flash: "flash", minimaxM3: "m3" } },
      quota: { accounting: "subscription_unknown", meteredFallback: "forbidden" }, escalation: "forbidden", permittedProtectedActions: [],
      sourceToolPolicy: { policyId: CCC_PLANNING_SOURCE_POLICY_I2.policyId, sha256: cccPlanningSourcePolicySha256() }, runtime,
    };
    const receipt = { ...body, operatorConfirmation: computeCccPlanningAuthorityReceiptDigest(body) };
    const input: CccPlanningStartInput = { projectId, requestBytes: encode(request), receiptBytes: encode(canonicalCccPrdJson(receipt)),
      confirmAuthority: receipt.operatorConfirmation, mode: "spec", budgetProfile: "standard", actor: "Test" };
    let qualifications = 0;
    const deps: CccPlanningG0Deps = { now: () => new Date().toISOString(), runtimeIdentity: async () => ({ ...runtime, keepaliveModelSource: "fusion-receipt-adapter" }),
      providers: async () => Object.entries(receipt.omniRoute.providerIds).map(([slot, id]) => ({ id, name: id, apiType: "openai-compatible", modelSync: "disabled",
        baseUrl: receipt.omniRoute.baseUrl, models: [{ id: receipt.models[slot as keyof typeof receipt.models], name: id }] })) as CustomProvider[],
      openProject: async () => ({ layer: h.layer(), projectPath: `${base}/target`, close: async () => {} }),
      assertTarget: async () => {}, qualify: async () => { qualifications++; },
    };
    return { input, deps, qualifications: () => qualifications };
  }
  async function counts() {
    const [row] = await h.adminDb().execute(sql`SELECT
      (SELECT count(*)::int FROM project.ccc_planning_runs) AS runs,
      (SELECT count(*)::int FROM project.tasks) AS tasks,
      (SELECT count(*)::int FROM project.workflow_work_items) AS items,
      (SELECT count(*)::int FROM project.task_documents) AS documents`);
    return row;
  }
  it("persists one native admission and returns the same run on replay within five seconds", async () => {
    const f = fixture();
    const begin = performance.now();
    const first = await startCccPlanningRun(f.input, f.deps);
    const replay = await startCccPlanningRun(f.input, f.deps);
    expect(performance.now() - begin).toBeLessThanOrEqual(5000);
    expect(first.runId).toMatch(/^ccc-plan:[a-f0-9]{24}$/u);
    expect(replay).toEqual(first);
    expect(first).toMatchObject({ state: "admitted", revision: 1, plannedPlanningNodes: 14 });
    expect(await counts()).toEqual({ runs: 1, tasks: 1, items: 1, documents: 3 });
    expect(f.qualifications()).toBe(2);
  });
  it("refuses a flipped authority confirmation with zero admission rows", async () => {
    const f = fixture();
    await expect(startCccPlanningRun({ ...f.input, confirmAuthority: "f".repeat(64) }, f.deps)).rejects.toMatchObject({ code: "G0_AUTHORITY_MISMATCH" });
    expect(await counts()).toEqual({ runs: 0, tasks: 0, items: 0, documents: 0 });
    expect(f.qualifications()).toBe(0);
  });
  it("serializes concurrent identical admissions to one native run", async () => {
    const f = fixture();
    const results = await Promise.all([startCccPlanningRun(f.input, f.deps), startCccPlanningRun(f.input, f.deps)]);
    expect(results[0]).toEqual(results[1]);
    expect(await counts()).toEqual({ runs: 1, tasks: 1, items: 1, documents: 3 });
  });
});
