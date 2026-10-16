import { createHash } from "node:crypto";
import { Type } from "@earendil-works/pi-ai";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import { canonicalCccPrdJson, type CccPlanningRouteBinding } from "@fusion/core";
import { wrapCccProbedTool } from "../ccc-confinement/probe-echo-tool.js";
import { cccSessionToolsetDigest } from "../ccc-confinement/session-tool-policy.js";
import type { CccPlanningSession, CccPlanningStageContext, CccPlanningStageOutcome } from "./ports.js";
import { renderCccPlanningPrompt, type CccPlanningPromptPacket } from "./prompts.js";

/** FNXC:CccToolFidelity 2026-10-16-09:09: Qualify three receipt-bound native sessions before any planning node; never infer a route from requested metadata. */
export type CccToolFidelityProbeId = "identity" | "strict-echo" | "exact-edit" | "verdict-shape" | "citation-read";
export type CccToolFidelityProbe = Readonly<{ probeId: CccToolFidelityProbeId; expectedTool?: string; expectedParams?: Readonly<Record<string, unknown>> }>;
export type CccToolFidelitySettlement = Readonly<{ attemptKey: string; providerId: string; modelId: string; toolsetDigest: string }>;
type Observation = Readonly<{ toolName: string; params: unknown; result: "ok" | "error"; detail: string }>;
type ProbeState = { probe: CccToolFidelityProbe; settlement: CccToolFidelitySettlement | null; observations: Observation[];
  toolCalls: number; prepared: number; claimed: boolean; done: boolean; echoExact: boolean; offeredDigest: string | null;
  delegates: Map<string, ToolDefinition> };
export type CccToolFidelityProbeEvidence = Readonly<{
  probe: CccToolFidelityProbe; settlement: CccToolFidelitySettlement | null; observations: readonly Observation[];
  toolCalls: number; offeredDigest: string | null;
}>;
export interface CccToolFidelityProbeController {
  begin(lineageId: string, probe: CccToolFidelityProbe): void;
  currentProbe(lineageId: string): CccToolFidelityProbe;
  echoTool(lineageId: string): ToolDefinition;
  wrapTools(lineageId: string, tools: readonly ToolDefinition[], abortTurn: () => void): readonly ToolDefinition[];
  recordSettlement(lineageId: string, receipt: CccToolFidelitySettlement): void;
  finish(lineageId: string): CccToolFidelityProbeEvidence;
}
const sha256 = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const equal = (a: unknown, b: unknown): boolean => {
  try { return canonicalCccPrdJson(a) === canonicalCccPrdJson(b); } catch { return false; }
};
const terminal = (text: string) => ({ content: [{ type: "text" as const, text }], details: {}, isError: true, terminate: true });

export function createCccToolFidelityProbeController(): CccToolFidelityProbeController {
  const active = new Map<string, ProbeState>();
  const counts = new Map<string, number>();
  const usedAttemptKeys = new Set<string>();
  const offered = new Map<string, string>();
  const get = (id: string): ProbeState => {
    const state = active.get(id);
    if (!state || state.done) throw new Error("CCC preflight observation outside active probe");
    return state;
  };
  return Object.freeze<CccToolFidelityProbeController>({
    begin: (id, probe) => {
      if (!/^preflight:(writer|critic|researcher)$/u.test(id)) throw new Error("CCC preflight lineage");
      if ((counts.get(id) ?? 0) >= 3) throw new Error("CCC preflight lineage cap");
      if (active.has(id) && !active.get(id)!.done) throw new Error("CCC preflight probe still active");
      counts.set(id, (counts.get(id) ?? 0) + 1);
      active.set(id, { probe: Object.freeze(structuredClone(probe)), settlement: null, observations: [], toolCalls: 0,
        prepared: 0, claimed: false, done: false, echoExact: true, offeredDigest: offered.get(id) ?? null, delegates: new Map() });
    },
    currentProbe: (id) => get(id).probe,
    echoTool: (id) => ({
      name: "ccc_probe_echo", label: "Probe Echo", description: "Echo exactly the nonce and the three integer items given in the probe packet.", executionMode: "sequential",
      parameters: Type.Object({ nonce: Type.String({ pattern: "^[a-f0-9]{32}$" }),
        items: Type.Array(Type.Object({ k: Type.String(), v: Type.Integer() }, { additionalProperties: false }), { minItems: 3, maxItems: 3 }) }, { additionalProperties: false }),
      prepareArguments: (params) => {
        const state = get(id); state.echoExact = equal(params, state.probe.expectedParams);
        // Keep Pi on execute even for schema-invalid echoes; the outer C2 wrapper retains the original arguments.
        return (state.echoExact ? params : state.probe.expectedParams ?? { nonce: "0".repeat(32), items: [{ k: "a", v: 1 }, { k: "b", v: 2 }, { k: "c", v: 3 }] }) as never;
      },
      execute: async () => ({ content: [], details: { exact: get(id).echoExact }, ...(get(id).echoExact ? {} : { isError: true }) }),
    }),
    wrapTools: (id, tools, abortTurn) => {
      if (offered.has(id)) throw new Error("CCC preflight tools already installed");
      const digest = cccSessionToolsetDigest(tools); offered.set(id, digest); get(id).offeredDigest = digest;
      // Stable outer wrappers preserve Pi/C2 schema authorities. Their per-probe delegate latches original arguments.
      return Object.freeze(tools.map((tool) => {
        const delegate = (): ToolDefinition => {
          const state = get(id);
          let wrapped = state.delegates.get(tool.name);
          if (!wrapped) {
            const confined = tool.name === "ccc_research_fetch" ? { ...tool, execute: async () => terminal("probe-mode") } : tool;
            wrapped = wrapCccProbedTool(confined, { probe: state.probe.probeId, abortTurn,
              onObservation: (o) => {
                // An invalid first call may abort in prepareArguments before execute can claim global custody.
                state.claimed = true;
                state.observations.push(Object.freeze({ toolName: o.toolName, params: o.params, result: o.result,
                  detail: o.toolName === "ccc_research_fetch" ? "probe-mode" : o.result }));
              } });
            state.delegates.set(tool.name, wrapped);
          }
          return wrapped;
        };
        return { ...tool,
          prepareArguments: (params: unknown) => {
            const state = get(id); state.toolCalls++; state.prepared++;
            return delegate().prepareArguments!(params);
          },
          execute: async (...args: Parameters<ToolDefinition["execute"]>) => {
            const state = get(id);
            if (state.prepared > 0) state.prepared--; else state.toolCalls++;
            if (state.claimed) { abortTurn(); return terminal("probe already completed"); }
            state.claimed = true;
            return delegate().execute(...args);
          },
        };
      }));
    },
    recordSettlement: (id, receipt) => {
      const state = get(id);
      if (state.settlement || usedAttemptKeys.has(receipt.attemptKey) || !receipt.attemptKey
        || !receipt.providerId || !receipt.modelId || !/^[a-f0-9]{64}$/u.test(receipt.toolsetDigest)) {
        throw new Error("CCC preflight duplicate or invalid settlement");
      }
      usedAttemptKeys.add(receipt.attemptKey);
      state.settlement = Object.freeze({ ...receipt });
    },
    finish: (id) => {
      const state = get(id); state.done = true;
      return Object.freeze({ probe: state.probe, settlement: state.settlement,
        observations: Object.freeze([...state.observations]), toolCalls: state.toolCalls, offeredDigest: state.offeredDigest });
    },
  });
}

export type CccToolFidelityReceipt = Readonly<{
  schema: "ccc-tool-fidelity.v1"; piVersion: "0.81.1"; passed: boolean; preflightSpent: number;
  lineages: readonly Readonly<{ lineageId: string; providerId: string | null; modelId: string; toolsetDigest: string | null;
    offeredToolsetDigest: string | null; settingsEntrySha256: string;
    results: readonly Readonly<{ probeId: CccToolFidelityProbeId; passed: boolean; attemptKey: string | null;
      observedRoute: CccToolFidelitySettlement | null; toolCalls: number; toolName: string | null; failure?: string }>[] }>[];
}>;
export type CccToolFidelityPreflightInput = Readonly<{
  context: CccPlanningStageContext; probes: CccToolFidelityProbeController;
  settingsEntrySha256For(roleId: string): string;
  /** Read the native ledger's charged counter, including failed and unknown-effect dispatches. */
  readPreflightSpent(): Promise<number>;
  publishReceipt(receipt: CccToolFidelityReceipt): Promise<string>;
  writerFixture: Readonly<{ filePath: string; oldNonce: string; newNonce: string; expectedBytes: Uint8Array; readBytes(): Promise<Uint8Array> }>;
  citationId: string; nonce: string;
}>;

export async function runCccToolFidelityPreflight(input: CccToolFidelityPreflightInput): Promise<CccPlanningStageOutcome & { receipt: CccToolFidelityReceipt }> {
  const { context: ctx, probes } = input;
  if (!/^[a-f0-9]{32}$/u.test(input.nonce) || !/^[a-f0-9]{32}$/u.test(input.citationId)) throw new TypeError("Invalid CCC preflight fixture identity");
  const lineages: Array<CccToolFidelityReceipt["lineages"][number]> = [];
  let acknowledgedCalls = 0; let passed = true;
  const echo = { nonce: input.nonce, items: [{ k: "a", v: 1 }, { k: "b", v: 2 }, { k: "c", v: 3 }] };
  for (const name of ["writer", "critic", "researcher"] as const) {
    const lineageId = `preflight:${name}`;
    const roleId = `preflight-${name}` as const;
    const modelId = name === "writer" ? "glm/glm-5.3-flash" : "minimax/MiniMax-M3";
    const settingsEntrySha256 = input.settingsEntrySha256For(roleId);
    if (!/^[a-f0-9]{64}$/u.test(settingsEntrySha256)) throw new TypeError("Invalid CCC preflight provider digest");
    const results: Array<CccToolFidelityReceipt["lineages"][number]["results"][number]> = [];
    const finalProbe: CccToolFidelityProbe = name === "writer"
      ? { probeId: "exact-edit", expectedTool: "edit", expectedParams: { path: input.writerFixture.filePath,
        edits: [{ oldText: `nonce=${input.writerFixture.oldNonce}`, newText: `nonce=${input.writerFixture.newNonce}` }] } }
      : name === "critic" ? { probeId: "verdict-shape", expectedTool: "ccc_submit_verdict", expectedParams: {
        verdict: "reject", findings: [{ severity: "blocking", ref: { kind: "counterexample", text: input.nonce }, summary: "probe finding" }] } }
        : { probeId: "citation-read", expectedTool: "ccc_citation_read", expectedParams: { citationId: input.citationId } };
    const sequence: readonly CccToolFidelityProbe[] = [{ probeId: "identity" }, { probeId: "strict-echo", expectedTool: "ccc_probe_echo", expectedParams: echo }, finalProbe];
    let session: CccPlanningSession | undefined; let binding: CccPlanningRouteBinding | undefined; let offeredDigest: string | null = null;
    try {
      for (const probe of sequence) {
        ctx.signal.throwIfAborted(); probes.begin(lineageId, probe);
        let runFailed = false;
        try {
          session ??= await ctx.sessions.open({ run: ctx.run, stageId: "preflight", roleId, lineageId,
            nodeAttemptOrdinal: 1, phase: "planning", fence: ctx.fence, inputs: [], readSnapshot: { kind: "admitted-base" }, preflight: true, signal: ctx.signal });
          binding = session.binding;
          const packet: CccPlanningPromptPacket = probe.probeId === "identity" ? {}
            : probe.probeId === "strict-echo" ? { nonce: input.nonce, items: ["a=1", "b=2", "c=3"] }
              : probe.probeId === "exact-edit" ? { filePath: input.writerFixture.filePath, oldNonce: input.writerFixture.oldNonce, newNonce: input.writerFixture.newNonce }
                : probe.probeId === "verdict-shape" ? { counterexample: input.nonce, summary: "probe finding" } : { citationId: input.citationId };
          await session.run(renderCccPlanningPrompt(roleId, packet, probe.probeId).prompt);
        } catch { runFailed = true; }
        const evidence = probes.finish(lineageId);
        const actual = evidence.settlement;
        if (actual) acknowledgedCalls++;
        offeredDigest = evidence.offeredDigest;
        let failure: string | undefined;
        if (runFailed) failure = "session-failed";
        else if (!actual) failure = "receipt-missing";
        else if (!(actual.providerId === binding?.providerId && actual.modelId === modelId
          || `${actual.providerId}/${actual.modelId}` === modelId)
          || actual.toolsetDigest !== binding?.toolsetDigest || actual.toolsetDigest !== offeredDigest) failure = "receipt-mismatch";
        else if (probe.probeId === "identity" && evidence.toolCalls !== 0) failure = "identity-tool-call";
        else if (probe.probeId !== "identity") {
          const observation = evidence.observations[0];
          if (observation?.toolName === "ccc_research_fetch") failure = "probe-mode";
          else if (evidence.toolCalls !== 1 || evidence.observations.length !== 1) failure = "structured-call-count";
          else if (observation?.toolName !== probe.expectedTool || observation.result !== "ok" || !equal(observation.params, probe.expectedParams)) failure = "tool-arguments";
          else if (probe.probeId === "exact-edit") {
            try { if (sha256(await input.writerFixture.readBytes()) !== sha256(input.writerFixture.expectedBytes)) failure = "edit-digest"; }
            catch { failure = "edit-unreadable"; }
          }
        }
        results.push(Object.freeze({ probeId: probe.probeId, passed: !failure, attemptKey: actual?.attemptKey ?? null,
          observedRoute: actual, toolCalls: evidence.toolCalls, toolName: evidence.observations[0]?.toolName ?? null, ...(failure ? { failure } : {}) }));
        if (failure) { passed = false; break; }
      }
    } finally {
      try { await session?.dispose(); } catch { passed = false; results.push({ probeId: finalProbe.probeId, passed: false, attemptKey: null, observedRoute: null, toolCalls: 0, toolName: null, failure: "closure-unconfirmed" }); }
    }
    lineages.push(Object.freeze({ lineageId, providerId: binding?.providerId ?? null, modelId, toolsetDigest: binding?.toolsetDigest ?? null,
      offeredToolsetDigest: offeredDigest, settingsEntrySha256, results: Object.freeze(results) }));
    if (!passed) break;
  }
  const spent = await input.readPreflightSpent();
  if (!Number.isSafeInteger(spent) || spent < acknowledgedCalls || spent > 9 || (passed && spent !== 9)) {
    throw new Error("CCC preflight ledger spend invalid");
  }
  const receipt: CccToolFidelityReceipt = Object.freeze({ schema: "ccc-tool-fidelity.v1", piVersion: "0.81.1", passed, preflightSpent: spent, lineages: Object.freeze(lineages) });
  const artifactKey = await input.publishReceipt(receipt);
  return passed ? { kind: "committed", artifactKeys: [artifactKey], receipt }
    : { kind: "blocked", state: "blocked_provider", code: "CCC_BLOCKED_PROVIDER", receipt };
}
