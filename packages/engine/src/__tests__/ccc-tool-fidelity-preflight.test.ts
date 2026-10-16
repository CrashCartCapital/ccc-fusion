import { Type } from "@earendil-works/pi-ai";
import { createEditToolDefinition, type ToolDefinition } from "@earendil-works/pi-coding-agent";
import type { CccPlanningRouteBinding } from "@fusion/core";
import { describe, expect, it, vi } from "vitest";
import { createCccToolFidelityProbeController, runCccToolFidelityPreflight } from "../ccc-planning/tool-fidelity-preflight.js";
import type { CccPlanningSessionFactory, CccPlanningStageContext } from "../ccc-planning/ports.js";
import { cccSessionToolsetDigest } from "../ccc-confinement/session-tool-policy.js";
import { renderCccPlanningPrompt } from "../ccc-planning/prompts.js";

function fixture(fault?: "extra-key" | "route" | "missing-receipt" | "fetch" | "wrong-edit" | "upstream" | "wrong-tool" | "duplicate-tool", editParams?: unknown) {
  const probes = createCccToolFidelityProbeController();
  const opened: Array<Parameters<CccPlanningSessionFactory["open"]>[0]> = [];
  const attempts: Record<string, string[]> = {};
  const aborts = vi.fn(); const grant = vi.fn(); const disposed = vi.fn(); const published = vi.fn(async () => "tool_fidelity_receipt");
  let edited = "nonce=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n";
  const editWrites = vi.fn(async (_path: string, content: string) => { if (fault !== "wrong-edit") edited = content; });
  const sessions: CccPlanningSessionFactory = { open: async (input) => {
    opened.push(input); attempts[input.lineageId] = [];
    const modelId = input.roleId === "preflight-writer" ? "glm/glm-5.3-flash" : "minimax/MiniMax-M3";
    const tool = (name: string, parameters: ToolDefinition["parameters"], execute?: ToolDefinition["execute"]): ToolDefinition => ({ name, label: name, description: name, parameters,
      execute: execute ?? (async () => ({ content: [{ type: "text", text: "ok" }], details: {} })) });
    const offered = [probes.echoTool(input.lineageId), tool("read", Type.Object({ path: Type.String() })),
      createEditToolDefinition("/scratch", { operations: {
        access: async () => undefined, readFile: async () => Buffer.from(edited), writeFile: editWrites,
      } }),
      tool("ccc_submit_verdict", Type.Object({ verdict: Type.String(), findings: Type.Array(Type.Any()) })),
      tool("ccc_citation_read", Type.Object({ citationId: Type.String() })),
      tool("ccc_research_fetch", Type.Object({ url: Type.String() }), async () => { grant(); return { content: [], details: {} }; })];
    const binding = { providerId: `pin-${input.roleId}`, modelId, toolsetDigest: cccSessionToolsetDigest(offered) } as CccPlanningRouteBinding;
    let aborted = false;
    const tools = probes.wrapTools(input.lineageId, offered, () => { aborted = true; aborts(); });
    return { binding, dispose: async () => { disposed(); }, run: async (prompt) => {
      aborted = false;
      const probe = probes.currentProbe(input.lineageId);
      const keys = attempts[input.lineageId]!;
      if (keys.length >= 3) throw new Error("L1 lineage cap");
      const attemptKey = `${input.lineageId}:pi-stream:${keys.length + 1}`; keys.push(attemptKey);
      if (fault !== "missing-receipt") probes.recordSettlement(input.lineageId, { attemptKey,
        providerId: fault === "upstream" ? modelId.split("/")[0]! : binding.providerId,
        modelId: fault === "route" ? "glm/latest" : fault === "upstream" ? modelId.split("/")[1]! : modelId, toolsetDigest: binding.toolsetDigest });
      if (probe.probeId !== "identity") {
        const selected = fault === "fetch" && input.roleId === "preflight-researcher" ? "ccc_research_fetch"
          : fault === "wrong-tool" ? "read" : probe.expectedTool!;
        const t = tools.find((candidate) => candidate.name === selected)!;
        const params = selected === "ccc_research_fetch" ? { url: "https://example.com" } : selected === "read" ? { path: "/scratch/fixture" }
          : selected === "edit" ? editParams ?? JSON.parse(/```json\n([^\n]+)\n```/u.exec(prompt)?.[1] ?? "null") : { ...probe.expectedParams,
          ...(fault === "extra-key" && probe.probeId === "strict-echo" ? { extra: true } : {}) };
        const prepared = t.prepareArguments?.(params) ?? params;
        await t.execute("call", prepared as never);
        if (fault === "duplicate-tool") {
          const duplicate = t.prepareArguments?.(params) ?? params;
          await t.execute("second-call", duplicate as never);
        }
        // A model that requests follow-up calls must be stopped by EVERY offered tool.
        if (!aborted) throw new Error("tool did not abort: fourth dispatch would follow");
      }
      return { submitted: [], verdict: null };
    } };
  } };
  const context = { run: { runId: "r", projectId: "p", planningTaskId: "t" }, fence: {}, signal: new AbortController().signal, sessions } as unknown as CccPlanningStageContext;
  return { probes, context, opened, attempts, aborts, grant, disposed, published, editWrites,
    input: { context, probes, settingsEntrySha256For: () => "e".repeat(64), publishReceipt: published,
      readPreflightSpent: async () => Object.values(attempts).reduce((total, keys) => total + keys.length, 0),
      writerFixture: { filePath: "/scratch/probe.txt", oldNonce: "a".repeat(32), newNonce: "b".repeat(32), expectedBytes: Buffer.from("nonce=" + "b".repeat(32) + "\n"), readBytes: async () => Buffer.from(edited) },
      citationId: "c".repeat(32), nonce: "a".repeat(32) } };
}

describe("C6 tool fidelity preflight", () => {
  it("uses three native lineages and exactly nine acknowledged calls with per-tool aborts", async () => {
    const f = fixture(); const result = await runCccToolFidelityPreflight(f.input);
    expect(result).toMatchObject({ kind: "committed", receipt: { preflightSpent: 9, passed: true } });
    expect(f.opened.map((open) => open.lineageId)).toEqual(["preflight:writer", "preflight:critic", "preflight:researcher"]);
    expect(f.opened.every((open) => open.preflight === true && open.nodeAttemptOrdinal === 1)).toBe(true);
    expect(Object.values(f.attempts).map((keys) => keys.length)).toEqual([3, 3, 3]);
    expect(f.aborts).toHaveBeenCalledTimes(6); expect(f.disposed).toHaveBeenCalledTimes(3);
    expect(f.published).toHaveBeenCalledTimes(1); expect(f.grant).not.toHaveBeenCalled();
    expect(f.editWrites).toHaveBeenCalledExactlyOnceWith("/scratch/probe.txt", "nonce=" + "b".repeat(32) + "\n");
    const prompt = renderCccPlanningPrompt("preflight-writer", { filePath: "/scratch/probe.txt", oldNonce: "a".repeat(32), newNonce: "b".repeat(32) }, "exact-edit").prompt;
    expect(JSON.parse(/```json\n([^\n]+)\n```/u.exec(prompt)![1]!)).toEqual({ path: "/scratch/probe.txt", edits: [{ oldText: "nonce=" + "a".repeat(32), newText: "nonce=" + "b".repeat(32) }] });
    expect(prompt).toContain("Do not add a newline, extra fields, a path prefix, or any other tool call.");
    for (const [oldText, newText] of [["a".repeat(32), "b".repeat(32)], ["nonce=" + "a".repeat(32) + "\n", "nonce=" + "b".repeat(32) + "\n"]]) {
      const noncanonical = fixture(undefined, { path: "/scratch/probe.txt", edits: [{ oldText, newText }] });
      const refused = await runCccToolFidelityPreflight(noncanonical.input);
      expect(refused).toMatchObject({ kind: "blocked", receipt: { passed: false } });
      expect(noncanonical.editWrites).toHaveBeenCalledExactlyOnceWith("/scratch/probe.txt", "nonce=" + "b".repeat(32) + "\n");
    }
    for (const edits of [[], [{ oldText: "nonce=" + "a".repeat(32) }], [{ oldText: 1, newText: "x" }], "invalid"]) {
      const malformed = fixture(undefined, { path: "/scratch/probe.txt", edits });
      const refused = await runCccToolFidelityPreflight(malformed.input);
      expect(refused).toMatchObject({ kind: "blocked", receipt: { passed: false } });
      expect(malformed.editWrites).not.toHaveBeenCalled();
    }
  });
  it.each(["extra-key", "route", "missing-receipt", "wrong-edit", "wrong-tool", "duplicate-tool"] as const)("blocks %s and publishes the actual failed observation", async (fault) => {
    const f = fixture(fault); const result = await runCccToolFidelityPreflight(f.input);
    expect(result).toMatchObject({ kind: "blocked", state: "blocked_provider", code: "CCC_BLOCKED_PROVIDER", receipt: { passed: false } });
    expect(f.published).toHaveBeenCalledTimes(1);
    expect(result.receipt.lineages.some((lineage) => lineage.results.some((r) => !r.passed))).toBe(true);
    expect(f.opened.length).toBe(1);
  });
  it("qualifies observed upstream identity while preserving raw receipt values", async () => {
    const f = fixture("upstream"); const result = await runCccToolFidelityPreflight(f.input);
    expect(result.kind).toBe("committed");
    expect(result.receipt.lineages[0]?.results[0]?.observedRoute).toMatchObject({ providerId: "glm", modelId: "glm-5.3-flash" });
  });
  it("refuses researcher fetch in probe mode before any grant spend", async () => {
    const f = fixture("fetch"); const result = await runCccToolFidelityPreflight(f.input);
    expect(result.kind).toBe("blocked"); expect(f.grant).not.toHaveBeenCalled();
    expect(result.receipt.lineages.at(-1)?.results.at(-1)).toMatchObject({ passed: false, failure: "probe-mode" });
  });
  it("caps each lineage at three probes and refuses stale or duplicate observations", async () => {
    const f = fixture(); await runCccToolFidelityPreflight(f.input);
    expect(() => f.probes.begin("preflight:writer", { probeId: "identity" })).toThrow(/cap/);
    expect(() => f.probes.recordSettlement("preflight:writer", { attemptKey: "fourth", providerId: "x", modelId: "x", toolsetDigest: "x" })).toThrow();
  });
  it("reports charged missing-receipt spend from the ledger and rejects invalid counters", async () => {
    const f = fixture("missing-receipt"); const result = await runCccToolFidelityPreflight(f.input);
    expect(result.receipt.preflightSpent).toBe(1);
    const invalid = fixture();
    await expect(runCccToolFidelityPreflight({ ...invalid.input, readPreflightSpent: async () => Number.NaN })).rejects.toThrow(/spend/);
    expect(invalid.published).not.toHaveBeenCalled();
  });
  it("suppresses every later tool after an uninhabitable first tool schema aborts", async () => {
    const probes = createCccToolFidelityProbeController(); const execute = vi.fn(async () => ({ content: [], details: {} }));
    probes.begin("preflight:writer", { probeId: "strict-echo" });
    const tools = probes.wrapTools("preflight:writer", [
      { name: "invalid", label: "invalid", description: "invalid", parameters: Type.Object({ impossible: Type.Never() }), execute },
      { name: "second", label: "second", description: "second", parameters: Type.Object({}), execute },
    ], () => undefined);
    tools[0]!.prepareArguments!({});
    await tools[1]!.execute("second", {} as never);
    expect(execute).not.toHaveBeenCalled();
  });
});
