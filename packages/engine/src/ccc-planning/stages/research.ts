import {
  canonicalCccPrdJson, CCC_PLANNING_SOURCE_POLICY_I2, CccPlanningRefusal, cccPlanningSourcePolicySha256,
  type CccPlanningArtifactRef,
} from "@fusion/core";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import { createCccCitationReadTool, createCccResearchFetchTool, type CccResearchCitation, type CccResearchSourcePolicy } from "../../ccc-research/research-fetch.js";
import type { CccPlanningArtifactPort, CccPlanningLedgerPort, CccPlanningStageFn } from "../ports.js";
import { cccPlanningRequestContextInputs } from "../request-context.js";
import {
  assertCccPlanningArtifactInputs, cccPlanningArtifactRef, cccPlanningSha256, latestCccPlanningArtifact, listCccPlanningStageArtifacts,
  parseCccPlanningArtifactJson, publishCccPlanningControllerArtifact, requireCccPlanningArtifact, runCccPlanningStageRole,
  type CccPlanningPromptDeps, type CccPlanningStageArtifact, type CccPlanningStageOpen,
} from "./shared.js";

export const CCC_PLANNING_SOURCE_VERIFICATION_SCHEMA = "ccc-planning.source-verification.v1" as const;
export type CccPlanningSourceVerificationV1 = Readonly<{
  schema: typeof CCC_PLANNING_SOURCE_VERIFICATION_SCHEMA;
  claims: readonly Readonly<{ citationId: string; quote: string; status: "supported" | "contradicted" | "not-found" }>[];
  unchecked: readonly string[];
}>;
export type CccPlanningStoredCitationV1 = Readonly<{ schema: "ccc-planning.citation.v1"; citation: CccResearchCitation; rawBase64: string }>;
const HEX32 = /^[a-f0-9]{32}$/u;
const HEX64 = /^[a-f0-9]{64}$/u;
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);

/** Publication schema stays engine-local: a quoted claim has inspectable exact bytes, not free-form reviewer prose. */
export function validateCccPlanningSourceVerificationV1(value: unknown): readonly string[] {
  const problems: string[] = [];
  if (!object(value) || value.schema !== CCC_PLANNING_SOURCE_VERIFICATION_SCHEMA) return ["source verification schema is required"];
  if (Object.keys(value).some((key) => !["schema", "claims", "unchecked"].includes(key))) problems.push("unknown source verification key");
  if (!Array.isArray(value.claims)) problems.push("claims must be an array");
  else for (const claim of value.claims) {
    if (!object(claim) || Object.keys(claim).some((key) => !["citationId", "quote", "status"].includes(key))
      || typeof claim.citationId !== "string" || !HEX32.test(claim.citationId) || typeof claim.quote !== "string" || claim.quote.length === 0
      || claim.quote.length > 16_384 || !["supported", "contradicted", "not-found"].includes(String(claim.status))) problems.push("claim needs citationId, a bounded exact quote and a fixed status");
  }
  if (!Array.isArray(value.unchecked) || value.unchecked.some((entry) => typeof entry !== "string" || entry.length === 0 || entry.length > 600)) problems.push("unchecked must contain bounded nonempty descriptions");
  return problems;
}

function citationFromArtifact(value: CccPlanningStageArtifact): Readonly<{ citation: CccResearchCitation; raw: Buffer }> {
  const stored = parseCccPlanningArtifactJson<CccPlanningStoredCitationV1>(value);
  const citation = stored.citation;
  if (stored.schema !== "ccc-planning.citation.v1" || !citation || !HEX32.test(citation.citationId) || !HEX64.test(citation.rawSha256)
    || typeof stored.rawBase64 !== "string" || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(stored.rawBase64)) {
    throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_ENVELOPE_INVALID", "citation has invalid stored bytes or identity");
  }
  const raw = Buffer.from(stored.rawBase64, "base64");
  if (raw.byteLength !== citation.rawBytes || cccPlanningSha256(raw) !== citation.rawSha256) throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_DIGEST_MISMATCH", "citation raw bytes drifted");
  const id = cccPlanningSha256(canonicalCccPrdJson({ requestedUrl: citation.requestedUrl, finalUrl: citation.finalUrl, rawSha256: citation.rawSha256, retrievedAt: citation.retrievedAt })).slice(0, 32);
  if (id !== citation.citationId || citation.policySha256 !== cccPlanningSourcePolicySha256()) throw new CccPlanningRefusal("CCC_PLANNING_SOURCE_POLICY_MISMATCH", "citation identity or admitted policy drifted");
  return { citation, raw };
}

/** Bind the existing C5 tools to native L1 grants and A1 citation artifacts; no fetch cache or parallel state is created. */
export function createCccPlanningResearchTools(input: Readonly<{
  open: CccPlanningStageOpen; ledger: CccPlanningLedgerPort; artifacts: CccPlanningArtifactPort;
  policy?: CccResearchSourcePolicy;
}>): readonly ToolDefinition[] {
  const policy: CccResearchSourcePolicy = input.policy ?? { ...CCC_PLANNING_SOURCE_POLICY_I2, policySha256: cccPlanningSourcePolicySha256() };
  const expected = { ...CCC_PLANNING_SOURCE_POLICY_I2, policySha256: cccPlanningSourcePolicySha256() };
  if (canonicalCccPrdJson(policy) !== canonicalCccPrdJson(expected)) throw new CccPlanningRefusal("CCC_PLANNING_SOURCE_POLICY_MISMATCH", "research tools require the admitted fixed source policy");
  if (input.open.stageId !== "research" || !["researcher", "source-verifier", "extraction-leaf"].includes(input.open.roleId)) throw new CccPlanningRefusal("CCC_PLANNING_ROUTE_NOT_ADMITTED", "research tools require an admitted research role");
  const ctx = { run: input.open.run, artifacts: input.artifacts };
  return Object.freeze([
    createCccResearchFetchTool({ policy, runId: input.open.run.runId, nodeId: input.open.lineageId, nodeAttempt: input.open.nodeAttemptOrdinal,
      grant: { reserve: (i) => input.ledger.reserveCccPlanningResearchFetch({ ...i, fence: input.open.fence }), settle: (i) => input.ledger.settleCccPlanningResearchFetch(i) },
      storeCitation: async (citation, raw) => {
        if (raw.byteLength !== citation.rawBytes || cccPlanningSha256(raw) !== citation.rawSha256 || citation.policySha256 !== policy.policySha256) throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_DIGEST_MISMATCH", "fetch bytes do not match citation");
        input.open.signal.throwIfAborted();
        await input.artifacts.publishCccPlanningArtifact({ planningTaskId: input.open.run.planningTaskId, runId: input.open.run.runId,
          slot: { runRevision: input.open.run.revision, stageId: "research", slot: citation.citationId.slice(0, 20), version: 1 }, kind: "citation",
          contentSchema: "ccc-planning.citation.v1", content: { type: "json", value: { schema: "ccc-planning.citation.v1", citation, rawBase64: Buffer.from(raw).toString("base64") } }, inputs: input.open.inputs,
          producer: { kind: "controller", roleId: "controller", instanceId: `controller:research:r${input.open.run.revision}` },
          policy: { promptVersion: "none", promptDigest: "none", toolPolicyVersion: policy.policyId, toolPolicyDigest: policy.policySha256 }, status: "complete",
          fence: { kind: "work_item_lease", workItemId: input.open.fence.workItemId, leaseOwner: input.open.fence.leaseOwner, attempt: input.open.fence.attempt, runId: input.open.run.runId },
        });
      },
    }),
    createCccCitationReadTool({ load: async (citationId) => {
      const values = await listCccPlanningStageArtifacts(ctx);
      const candidates = values.filter((value) => value.record.envelope.kind === "citation" && value.record.envelope.status === "complete");
      for (const value of candidates) {
        const stored = citationFromArtifact(value);
        if (stored.citation.citationId === citationId) return stored;
      }
      throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_INPUT_UNPUBLISHED", `citation ${citationId} is absent in this revision`);
    } }),
  ]);
}

function citedSources(evidence: CccPlanningStageArtifact, values: readonly CccPlanningStageArtifact[]): CccPlanningStageArtifact[] {
  const citations = values.filter((a) => a.record.envelope.kind === "citation" && a.record.envelope.status === "complete");
  const known = citations.map((a) => ({ artifact: a, ...citationFromArtifact(a) }));
  const ids = [...evidence.text.matchAll(/\b[a-f0-9]{32}\b/gu)].map((m) => m[0]);
  for (const id of ids) if (!known.some((a) => a.citation.citationId === id)) throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_INPUT_UNPUBLISHED", `research cites unknown citation ${id}`);
  for (const match of evidence.text.matchAll(/https?:\/\/[^\s<>"')\]]+/gu)) {
    if (!known.some((a) => (a.citation.requestedUrl === match[0] || a.citation.finalUrl === match[0]) && ids.includes(a.citation.citationId))) {
      throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_INPUT_UNPUBLISHED", "research URL is not backed by a stored cited source");
    }
  }
  return known.filter((a) => ids.includes(a.citation.citationId)).map((a) => a.artifact);
}

export function checkCccPlanningSourceVerification(value: CccPlanningStageArtifact, citations: readonly CccPlanningStageArtifact[]): CccPlanningSourceVerificationV1 {
  const content = parseCccPlanningArtifactJson<CccPlanningSourceVerificationV1>(value);
  const problems = validateCccPlanningSourceVerificationV1(content);
  if (problems.length) throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_ENVELOPE_INVALID", problems.join("; "));
  const sources = citations.map(citationFromArtifact);
  for (const claim of content.claims) {
    const source = sources.find((s) => s.citation.citationId === claim.citationId);
    if (!source) throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_INPUT_UNPUBLISHED", `verification cites unknown citation ${claim.citationId}`);
    if (source.raw.indexOf(Buffer.from(claim.quote, "utf8")) < 0) throw new CccPlanningRefusal("CCC_PLANNING_REQUEST_QUOTE_UNRESOLVED", "source verification quote is absent from exact citation bytes");
  }
  for (const source of sources) if (!content.claims.some((claim) => claim.citationId === source.citation.citationId)) throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_INPUT_UNPUBLISHED", "source verifier did not check a cited public source");
  return content;
}

/* FNXC:CccPlanningResearch 2026-10-16-09:19: Public assertions require fetched citation artifacts and independent exact-byte source checks. A half-published research stage reuses its completed evidence but still runs the missing verifier. */
export function createCccPlanningResearchStage(deps: CccPlanningPromptDeps): CccPlanningStageFn {
  return async (ctx) => {
    let values = await listCccPlanningStageArtifacts(ctx);
    const request = requireCccPlanningArtifact(values, "original_request");
    const acceptance = requireCccPlanningArtifact(values, "acceptance_cases", "intent-assessor");
    const acceptanceReview = requireCccPlanningArtifact(values, "acceptance_review", "acceptance-reviewer");
    if (parseCccPlanningArtifactJson<{ verdict: string }>(acceptanceReview).verdict !== "accept") return { kind: "rejected", code: "CCC_PLANNING_REVIEW_REJECTED" };
    const inputs = await cccPlanningRequestContextInputs(ctx, acceptance, [request, acceptance].map(cccPlanningArtifactRef));
    let evidence = latestCccPlanningArtifact(values, "research_evidence", "researcher", "research");
    if (!evidence || evidence.record.envelope.status !== "complete") {
      const result = await runCccPlanningStageRole(ctx, deps, { roleId: "researcher", inputs });
      evidence = requireCccPlanningArtifact(result.submitted, "research_evidence", "researcher", "research");
    }
    assertCccPlanningArtifactInputs(evidence, inputs);
    values = await listCccPlanningStageArtifacts(ctx);
    const citations = citedSources(evidence, values);
    let verification = latestCccPlanningArtifact(values, "source_verification", "source-verifier", "research");
    if (!verification || verification.record.envelope.status !== "complete") {
      const result = await runCccPlanningStageRole(ctx, deps, { roleId: "source-verifier", inputs: [evidence, ...citations].map(cccPlanningArtifactRef) });
      verification = requireCccPlanningArtifact(result.submitted, "source_verification", "source-verifier", "research");
    }
    assertCccPlanningArtifactInputs(verification, [evidence, ...citations].map(cccPlanningArtifactRef));
    const checked = checkCccPlanningSourceVerification(verification, citations);
    if (checked.unchecked.length > 0 || checked.claims.some((claim) => claim.status !== "supported")) {
      const inputs: CccPlanningArtifactRef[] = [evidence, verification, ...citations].map(cccPlanningArtifactRef);
      await publishCccPlanningControllerArtifact(ctx, { kind: "objection", slot: "sourceblocking", contentSchema: "ccc-planning.objection.v1", inputs,
        content: { type: "json", value: { stageId: "research", reviewerRoleId: "source-verifier", severity: "blocking", ref: { kind: "artifact", artifactKey: verification.record.key }, summary: "Consequential source claims remain unsupported or unchecked.", reviewedRef: cccPlanningArtifactRef(evidence) } } });
      return { kind: "rejected", code: "CCC_PLANNING_REVIEW_REJECTED" };
    }
    return { kind: "committed", artifactKeys: [evidence.record.key, verification.record.key, ...citations.map((a) => a.record.key)] };
  };
}
