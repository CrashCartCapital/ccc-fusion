import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createEditToolDefinition } from "@earendil-works/pi-coding-agent";
import { canonicalCccPrdJson, cccPlanningRole, type CccPlanningRouteBinding } from "@fusion/core";
import { createCccVerdictTool } from "../ccc-confinement/verdict-tool.js";
import { cccSessionToolsetDigest } from "../ccc-confinement/session-tool-policy.js";
import { cccPlanningSha256 } from "../ccc-planning/stages/shared.js";
import type { CccPlanningStageContext, CccPlanningSessionFactory } from "../ccc-planning/ports.js";
import type { CccPlanningSessionPublicationContext } from "../ccc-planning/session-factory.js";
import { createNativeCccPlanningPreflight, nativeCccPlanningProbeFixture, type NativeCccPlanningPreflightDeps } from "../ccc-planning/native-preflight.js";
import { createCccSubmitArtifactTool } from "../ccc-confinement/submit-artifact-tool.js";
import type { CccPlanningSessionOpen } from "../ccc-planning/session-factory.js";
import { renderCccPlanningPrompt } from "../ccc-planning/prompts.js";
import type { CccPlanningLiveAuthorityReceiptV1 } from "@fusion/core";
const receipt = { issuedAt: "2026-10-16T00:00:00.000Z", operatorConfirmation: "a".repeat(64) } as CccPlanningLiveAuthorityReceiptV1;
describe("native preflight fixture", () => {
  it("freezes replay-stable nonces, exact scratch bytes and valid ordered probe prompts", () => {
    const a = nativeCccPlanningProbeFixture("ccc-plan:0123456789abcdef01234567", receipt);
    const b = nativeCccPlanningProbeFixture("ccc-plan:0123456789abcdef01234567", receipt);
    expect(a).toEqual(b);
    expect(a.nonce).toMatch(/^[a-f0-9]{32}$/);
    expect(a.writer.filePath).toBe("scratch/preflight-nonce.txt");
    expect(a.writer.after).toBe(a.writer.before.replace(a.writer.oldNonce, a.writer.newNonce));
    for (const role of ["preflight-writer", "preflight-critic", "preflight-researcher"] as const) {
      expect(a.prompts[role]).toHaveLength(3);
      expect(a.prompts[role][0]).toBe(renderCccPlanningPrompt(role, {}, "identity").prompt);
    }
    expect(a.citation.citation.rawBytes).toBe(a.citation.raw.byteLength);
    expect(a.prompts["preflight-researcher"][2]).toContain(a.citation.citation.citationId);
  });
  it("offers the real researcher submission tool with a bounded refused probe schema", async () => {
    const native = createNativeCccPlanningPreflight({ receipt, runId: "ccc-plan:0123456789abcdef01234567" } as NativeCccPlanningPreflightDeps);
    const publication = await native.resolveRole({ preflight: true, stageId: "preflight", roleId: "preflight-researcher" } as CccPlanningSessionOpen);
    expect(() => createCccSubmitArtifactTool({ ...publication, onSubmit: async () => { throw new Error("must not publish"); } })).not.toThrow();
  });
  it.each([false, true])("runs real probe tools and records native publications while fetchFault=%s", async (fetchFault) => {
    const root = await mkdtemp(join(tmpdir(), "ccc-native-c6-offline-"));
    const writerRoot = join(root, "scratch"); await mkdir(writerRoot);
    const runId = "ccc-plan:0123456789abcdef01234567";
    const modelReceipt = { ...receipt, models: { glm53: "glm/glm-5.3", glm53Flash: "glm/glm-5.3-flash", minimaxM3: "minimax/MiniMax-M3" } } as CccPlanningLiveAuthorityReceiptV1;
    const fixture = nativeCccPlanningProbeFixture(runId, modelReceipt);
    const pins = Object.values(modelReceipt.models).map((modelId) => ({ modelId, providerId: `pin-${modelId}`, settingsEntrySha256: "e".repeat(64) }));
    const native = createNativeCccPlanningPreflight({ receipt: modelReceipt, runId, pins, technicalProof: { schema: "ccc-planning.native-technical-proof.v1", runId, authority: { artifactKey: "authority", digest: "a".repeat(64) }, policyDigest: "b".repeat(64) }, shell: { qualification: { receiptSha256: "c".repeat(64) }, nativeQualification: { probes: [] } } } as unknown as NativeCccPlanningPreflightDeps);
    let charged = 0; const opened: string[] = []; const disposed = vi.fn(); const aborted = vi.fn(); const reserve = vi.fn();
    const publicationInputs: Array<Record<string, unknown>> = [];
    const publish = vi.fn(async (input: Record<string, unknown>) => {
      publicationInputs.push(input); const key = `artifact${publicationInputs.length}`;
      return { key, envelope: { outputDigest: cccPlanningSha256(canonicalCccPrdJson(input.content)) } };
    });
    // The provider/session is the only synthetic seam. Real C6 wrappers, Pi edit, strict verdict, citation read and native publication adapter run unchanged.
    const sessions: CccPlanningSessionFactory = { open: async (open) => {
      opened.push(open.lineageId); const role = cccPlanningRole(open.roleId);
      await native.prepareSession(open, { repositoryRoot: root, packetRoot: root, writeRoots: open.roleId === "preflight-writer" ? [writerRoot] : [] });
      const publication = await native.resolveRole(open);
      let binding: CccPlanningRouteBinding;
      const context = (): CccPlanningSessionPublicationContext => ({ open, binding, producer: { kind: "model", roleId: open.roleId, instanceId: `fixture:${open.lineageId}`, attemptRef: `fixture:${charged}`, requestedModel: role.modelId, resolvedModel: role.modelId, routeReceiptDigest: "d".repeat(64) } });
      const base = [...publication.additionalTools!(() => undefined)];
      if (open.roleId === "preflight-writer") base.push(createEditToolDefinition(root, { operations: { access: async () => undefined, readFile: (path) => readFile(path), writeFile: (path, content) => writeFile(path, content) } }));
      if (open.roleId === "preflight-critic") base.push(createCccVerdictTool({ requirementIds: null, artifactKeys: [], reviewedPaths: null, onVerdict: (v) => publication.publishVerdict(v, context()) }));
      if (open.roleId === "preflight-researcher") base.push(createCccSubmitArtifactTool({ ...publication, onSubmit: (submission) => publication.publishSubmission(submission, context()) }));
      const tools = publication.transformTools!(base, aborted);
      binding = { providerId: `pin-${role.modelId}`, modelId: role.modelId, toolsetDigest: cccSessionToolsetDigest(tools) } as CccPlanningRouteBinding;
      let turn = 0;
      return { binding, dispose: async () => { disposed(); }, run: async (prompt) => {
        expect(prompt).toBe(fixture.prompts[open.roleId as keyof typeof fixture.prompts][turn]);
        charged++; await native.onAcknowledgedAttempt(open, { attemptKey: `ack-${charged}`, providerId: role.modelId.split("/")[0]!, modelId: role.modelId.split("/")[1]!, toolsetDigest: binding.toolsetDigest });
        if (turn > 0) {
          const lastTool = open.roleId === "preflight-writer" ? "edit" : open.roleId === "preflight-critic" ? "ccc_submit_verdict" : fetchFault ? "ccc_research_fetch" : "ccc_citation_read";
          const tool = tools.find((t) => t.name === (turn === 1 ? "ccc_probe_echo" : lastTool))!;
          const params = turn === 1 ? { nonce: fixture.nonce, items: [{ k: "a", v: 1 }, { k: "b", v: 2 }, { k: "c", v: 3 }] }
            : lastTool === "edit" ? { path: fixture.writer.filePath, edits: [{ oldText: `nonce=${fixture.writer.oldNonce}`, newText: `nonce=${fixture.writer.newNonce}` }] }
              : lastTool === "ccc_submit_verdict" ? { verdict: "reject", findings: [{ severity: "blocking", ref: { kind: "counterexample", text: fixture.nonce }, summary: "probe finding" }] }
                : lastTool === "ccc_research_fetch" ? { url: "https://nodejs.org/docs/latest-v24.x/api/console.html" } : { citationId: fixture.citation.citation.citationId };
          const prepared = tool.prepareArguments?.(params) ?? params; await tool.execute(`call-${charged}`, prepared as never);
        }
        turn++; return { submitted: [], verdict: null };
      } };
    } };
    const ctx = { run: { runId, planningTaskId: "FN-1", revision: 1 }, stageId: "preflight", fence: { workItemId: "item", leaseOwner: "owner", attempt: 1 }, signal: new AbortController().signal, sessions,
      artifacts: { publishCccPlanningArtifact: publish }, ledger: { inspectCccPlanningRun: async () => ({ budgets: { planning: { preflightSpent: charged } } }), reserveCccPlanningResearchFetch: reserve } } as unknown as CccPlanningStageContext;
    try {
      const result = await native.runPreflight(ctx);
      expect(result.kind).toBe(fetchFault ? "blocked" : "committed");
      expect(charged).toBe(9); expect(opened).toEqual(["preflight:writer", "preflight:critic", "preflight:researcher"]);
      expect(disposed).toHaveBeenCalledTimes(3); expect(aborted).toHaveBeenCalledTimes(6); expect(reserve).not.toHaveBeenCalled();
      expect(publicationInputs.map((i) => i.kind)).toEqual(["confinement_qualification", "model_receipt", "tool_fidelity_receipt"]);
      const critic = publicationInputs[1]!; expect(critic.producer).toMatchObject({ kind: "model", roleId: "preflight-critic", attemptRef: "fixture:6" });
      const fidelity = (publicationInputs[2]!.content as { value: { preflightSpent: number; passed: boolean; providerPins: unknown } }).value;
      expect(fidelity).toMatchObject({ preflightSpent: 9, passed: !fetchFault, providerPins: pins });
    } finally { await rm(root, { recursive: true, force: true }); }
  });
});
