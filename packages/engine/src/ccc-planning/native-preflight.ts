import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { canonicalCccPrdJson, CCC_PLANNING_SOURCE_POLICY_I2, cccPlanningSourcePolicySha256,
  type CccPlanningArtifactRef, type CccPlanningLiveAuthorityReceiptV1 } from "@fusion/core";
import { createCccCitationReadTool, createCccResearchFetchTool, type CccResearchCitation } from "../ccc-research/research-fetch.js";
import { CCC_PLANNING_NATIVE_SYSTEM_PROMPT } from "./native-publication.js";
import { cccPlanningPromptIdentity, renderCccPlanningPrompt } from "./prompts.js";
import { cccPlanningPreflightPromptDigest, cccPlanningSessionPromptDigest, type CccPlanningRolePublication,
  type CccPlanningSessionFactoryOptions, type CccPlanningSessionOpen } from "./session-factory.js";
import { createCccToolFidelityProbeController, runCccToolFidelityPreflight, type CccToolFidelityReceipt } from "./tool-fidelity-preflight.js";
import { cccPlanningSha256 } from "./stages/shared.js";
import type { CccPlanningStageContext } from "./ports.js";
import type { NativeCccPlanningPin } from "./native-context.js";
import type { NativeCccPlanningTechnicalProof } from "./native-technical-proof.js";
import type { resolveNativeCccPlanningQualification } from "./g0-native.js";

type PreflightRole = "preflight-writer" | "preflight-critic" | "preflight-researcher";
export function nativeCccPlanningProbeFixture(runId: string, receipt: CccPlanningLiveAuthorityReceiptV1) {
  const digest = (tag: string) => cccPlanningSha256(`${runId}:${receipt.operatorConfirmation}:${tag}`).slice(0, 32);
  const nonce = digest("echo"); const oldNonce = digest("old"); const newNonce = digest("new");
  const writer = { filePath: "scratch/preflight-nonce.txt", oldNonce, newNonce,
    before: `header=ccc-preflight\nnonce=${oldNonce}\nfooter=unchanged\n`, after: `header=ccc-preflight\nnonce=${newNonce}\nfooter=unchanged\n` };
  const raw = Buffer.from("CCC-Fusion native citation-read qualification fixture.\n");
  const fields = { requestedUrl: "https://nodejs.org/docs/latest-v24.x/api/console.html", finalUrl: "https://nodejs.org/docs/latest-v24.x/api/console.html",
    rawSha256: cccPlanningSha256(raw), retrievedAt: receipt.issuedAt };
  const citation: CccResearchCitation = { ...fields, citationId: cccPlanningSha256(canonicalCccPrdJson(fields)).slice(0, 32),
    redirectChain: [], resolvedAddress: "fixture", status: 200, contentType: "text/plain", rawBytes: raw.byteLength,
    truncated: false, policySha256: cccPlanningSourcePolicySha256() };
  const promptsFor = (role: PreflightRole): readonly string[] => [
    renderCccPlanningPrompt(role, {}, "identity").prompt,
    renderCccPlanningPrompt(role, { nonce, items: ["a=1", "b=2", "c=3"] }, "strict-echo").prompt,
    role === "preflight-writer" ? renderCccPlanningPrompt(role, { filePath: writer.filePath, oldNonce, newNonce }, "exact-edit").prompt
      : role === "preflight-critic" ? renderCccPlanningPrompt(role, { counterexample: nonce, summary: "probe finding" }, "verdict-shape").prompt
        : renderCccPlanningPrompt(role, { citationId: citation.citationId }, "citation-read").prompt,
  ];
  const prompts = { "preflight-writer": promptsFor("preflight-writer"), "preflight-critic": promptsFor("preflight-critic"),
    "preflight-researcher": promptsFor("preflight-researcher") };
  return { nonce, writer, citation: { citation, raw }, prompts };
}

export type NativeCccPlanningPreflightDeps = Readonly<{
  receipt: CccPlanningLiveAuthorityReceiptV1; runId: string; pins: readonly NativeCccPlanningPin[];
  technicalProof: NativeCccPlanningTechnicalProof;
  shell: Awaited<ReturnType<typeof resolveNativeCccPlanningQualification>>;
}>;

/** FNXC:CccPlanningNativePreflight 2026-10-16-09:57: C6 uses three real SF sessions and nine acknowledged Pi calls. Every offered tool is probed; a researcher fetch is refused before a native grant or network request. */
export function createNativeCccPlanningPreflight(deps: NativeCccPlanningPreflightDeps) {
  const fixture = nativeCccPlanningProbeFixture(deps.runId, deps.receipt);
  const probes = createCccToolFidelityProbeController();
  let writerFixturePath: string | null = null;
  const prepareSession: NonNullable<CccPlanningSessionFactoryOptions["prepareSession"]> = async (open, roots) => {
    if (open.roleId !== "preflight-writer") return;
    if (!open.preflight || roots.writeRoots.length !== 1) throw new Error("native preflight writer has no unique scratch root");
    writerFixturePath = join(roots.writeRoots[0]!, "preflight-nonce.txt");
    await writeFile(writerFixturePath, fixture.writer.before, { flag: "wx", mode: 0o600 });
  };
  const onAcknowledgedAttempt: NonNullable<CccPlanningSessionFactoryOptions["onAcknowledgedAttempt"]> = (open, receipt) => {
    if (open.preflight) probes.recordSettlement(open.lineageId, receipt);
  };
  const resolveRole = async (open: CccPlanningSessionOpen): Promise<CccPlanningRolePublication> => {
    if (!open.preflight || open.stageId !== "preflight" || !Object.hasOwn(fixture.prompts, open.roleId)) throw new Error("native preflight role mismatch");
    const prompts = fixture.prompts[open.roleId as PreflightRole];
    const acceptedPromptDigests = prompts.map((prompt) => cccPlanningSessionPromptDigest(CCC_PLANNING_NATIVE_SYSTEM_PROMPT, prompt));
    const promptDigest = cccPlanningPreflightPromptDigest(acceptedPromptDigests);
    return { systemPrompt: CCC_PLANNING_NATIVE_SYSTEM_PROMPT, promptDigest, acceptedPromptDigests,
      promptVersion: cccPlanningPromptIdentity(open.roleId).promptVersion,
      allowedKinds: open.roleId === "preflight-researcher" ? ["model_receipt"] : [],
      contentSchemas: open.roleId === "preflight-researcher" ? { "ccc-planning.preflight-model-receipt.v1": () => ["preflight has no author artifact submission"] } : {},
      requirementIds: null, reviewedPaths: null,
      publishSubmission: async () => { throw new Error("preflight has no author artifact submission"); },
      publishVerdict: async (verdict, context) => {
        if (context.open !== open || context.producer.kind !== "model" || context.producer.roleId !== "preflight-critic") throw new Error("preflight verdict lacks actual model custody");
        const record = await currentContext!.artifacts.publishCccPlanningArtifact({ planningTaskId: open.run.planningTaskId, runId: open.run.runId,
          slot: { runRevision: open.run.revision, stageId: "preflight", slot: "criticverdict", version: 1 }, kind: "model_receipt",
          contentSchema: "ccc-planning.preflight-model-receipt.v1", content: { type: "json", value: { schema: "ccc-planning.preflight-model-receipt.v1", verdict } },
          inputs: open.inputs, producer: context.producer, policy: { promptVersion: cccPlanningPromptIdentity(open.roleId).promptVersion,
            promptDigest, toolPolicyVersion: "ccc-critic-tools.v1", toolPolicyDigest: context.binding.toolsetDigest }, status: "complete",
          fence: { kind: "work_item_lease", workItemId: open.fence.workItemId, leaseOwner: open.fence.leaseOwner, attempt: open.fence.attempt, runId: open.run.runId } });
        return { artifactKey: record.key, digest: record.envelope.outputDigest };
      },
      additionalTools: () => {
        const tools = [probes.echoTool(open.lineageId)];
        if (open.roleId === "preflight-researcher") {
          const ctx = currentContext!;
          tools.push(createCccResearchFetchTool({ policy: { ...CCC_PLANNING_SOURCE_POLICY_I2, policySha256: cccPlanningSourcePolicySha256() },
            runId: open.run.runId, nodeId: open.lineageId, nodeAttempt: open.nodeAttemptOrdinal,
            grant: { reserve: (i) => ctx.ledger.reserveCccPlanningResearchFetch({ ...i, fence: open.fence }), settle: (i) => ctx.ledger.settleCccPlanningResearchFetch(i) },
            storeCitation: async () => { throw new Error("preflight may not fetch or store a public citation"); } }),
          createCccCitationReadTool({ load: async (citationId) => {
            if (citationId !== fixture.citation.citation.citationId) throw new Error("unknown trusted preflight citation");
            return fixture.citation;
          } }));
        }
        return tools;
      },
      transformTools: (tools, abort) => probes.wrapTools(open.lineageId, tools, abort),
    };
  };
  let currentContext: CccPlanningStageContext | null = null;
  const runPreflight = async (ctx: CccPlanningStageContext) => {
    if (currentContext) throw new Error("native preflight execution is already owned");
    currentContext = ctx;
    const publish = async (kind: "confinement_qualification" | "tool_fidelity_receipt", slot: string, contentSchema: string, value: unknown): Promise<CccPlanningArtifactRef> => {
      const record = await ctx.artifacts.publishCccPlanningArtifact({ planningTaskId: ctx.run.planningTaskId, runId: ctx.run.runId,
        slot: { runRevision: ctx.run.revision, stageId: "preflight", slot, version: 1 }, kind, contentSchema,
        content: { type: "json", value }, inputs: [deps.technicalProof.authority],
        producer: { kind: "controller", roleId: "controller", instanceId: `${ctx.run.runId}:native-preflight` },
        policy: { promptVersion: "none", promptDigest: "none", toolPolicyVersion: "ccc-planning.native-preflight.v1", toolPolicyDigest: deps.technicalProof.policyDigest },
        status: "complete", fence: { kind: "work_item_lease", workItemId: ctx.fence.workItemId, leaseOwner: ctx.fence.leaseOwner, attempt: ctx.fence.attempt, runId: ctx.run.runId } });
      return { artifactKey: record.key, digest: record.envelope.outputDigest };
    };
    try {
      const qualification = await publish("confinement_qualification", "qualification", "ccc-planning.native-confinement-qualification.v1", {
        schema: "ccc-planning.native-confinement-qualification.v1", nativeTechnicalProof: deps.technicalProof,
        qualification: deps.shell.qualification, nativeQualification: deps.shell.nativeQualification });
      const result = await runCccToolFidelityPreflight({ context: ctx, probes, nonce: fixture.nonce, citationId: fixture.citation.citation.citationId,
        settingsEntrySha256For: (roleId) => {
          const model = roleId === "preflight-writer" ? deps.receipt.models.glm53Flash : deps.receipt.models.minimaxM3;
          const pin = deps.pins.find((p) => p.modelId === model);
          if (!pin) throw new Error("native preflight settings pin missing"); return pin.settingsEntrySha256;
        },
        readPreflightSpent: async () => (await ctx.ledger.inspectCccPlanningRun(ctx.run.runId)).budgets.planning.preflightSpent,
        publishReceipt: async (receipt: CccToolFidelityReceipt) => (await publish("tool_fidelity_receipt", "fidelity", receipt.schema,
          { ...receipt, nativeTechnicalProof: deps.technicalProof, providerPins: deps.pins })).artifactKey,
        writerFixture: { ...fixture.writer, expectedBytes: Buffer.from(fixture.writer.after), readBytes: async () => {
          if (!writerFixturePath) throw new Error("preflight writer fixture was not prepared"); return readFile(writerFixturePath);
        } },
      });
      return result.kind === "committed" ? { ...result, artifactKeys: [qualification.artifactKey, ...result.artifactKeys] } : result;
    } finally { currentContext = null; }
  };
  return Object.freeze({ resolveRole, prepareSession, onAcknowledgedAttempt, runPreflight });
}
