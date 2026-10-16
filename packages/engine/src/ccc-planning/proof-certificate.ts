import { createHash } from "node:crypto";
import {
  canonicalCccPrdJson, cccPlanningNativeProofCertificateId, matchCccPlanningNativeReviewAttempt,
  readCccPlanningNativeAcceptanceWithinTransaction, CccCampaignContextError, CccPlanningRefusal, drizzleSql as sql,
  getCccPlanningRunForTask, inspectCccPlanningRun, listCccCampaignProofAttemptsForCommit,
  validateCccPlanningProofResultsV1,
  type AsyncDataLayer, type CccPlanningArtifactRef, type CccPlanningArtifactProducer,
  type CccPlanningProofResultsV1, type CccPlanningRunStatusV1, type CccPlanningRunCustody,
  type CccPlanningProofCertificateV1, type CccPlanningNativeReviewAttempt,
} from "@fusion/core";
import type { CccPlanningArtifactPort } from "./ports.js";
import { readCccPlanningSpecReady } from "./spec-ready.js";
import { cccPlanningRequestContextInputs } from "./request-context.js";
import { readCccPlanningStageArtifact } from "./stages/shared.js";

const sha = (value: string) => createHash("sha256").update(value).digest("hex");
function refuse(message: string): never { throw new CccPlanningRefusal("CCC_PLANNING_REVIEWED_BYTES_DRIFT", message); }

export type { CccPlanningProofCertificateV1 } from "@fusion/core";

/** FNXC:CccPlanningProofCertificate 2026-10-16-10:40: Core owns canonical certificate identity and native semantic acceptance for both durable transitions and completion reads. */
export function cccPlanningProofCertificateId(value: Omit<CccPlanningProofCertificateV1, "proofCertificateId">): string {
  return cccPlanningNativeProofCertificateId(value);
}

export async function readCccPlanningSettledProofResults(i: Readonly<{
  layer: AsyncDataLayer; importId: string; campaignId: string; taskId: string;
  sourceCommit: string; sourceTree: string; proofIds: readonly string[]; phase: "task" | "final_integrated";
  fence?: Readonly<{ workItemId: string; runId: string; attempt: number }>;
}>): Promise<CccPlanningProofResultsV1> {
  const attempts = await listCccCampaignProofAttemptsForCommit(i);
  const proofIds = [...i.proofIds].sort();
  const results = proofIds.map((proofId) => {
    const matches = attempts.filter((a) => a.proofId === proofId && a.phase === i.phase && a.sourceTree === i.sourceTree
      && (!i.fence || a.workItemId === i.fence.workItemId && a.runId === i.fence.runId && a.workItemAttempt === i.fence.attempt));
    if (matches.length !== 1) return refuse(`proof ${proofId} has no unique settled candidate attempt`);
    const a = matches[0]!;
    if ((a.state !== "committed" && a.state !== "proved_failed") || !a.result || !a.terminalEnvelopeSha256)
      return refuse(`proof ${proofId} has not settled`);
    return { proofId, attemptKey: a.attemptKey, state: a.state, resultSuccess: a.result.success,
      exitCode: a.result.exitCode, durationMs: a.result.durationMs, stdoutSha256: a.result.stdoutSha256,
      stderrSha256: a.result.stderrSha256, terminalEnvelopeSha256: a.terminalEnvelopeSha256 };
  });
  const value: CccPlanningProofResultsV1 = { sourceCommit: i.sourceCommit, sourceTree: i.sourceTree, proofIds, phase: i.phase, results };
  const problems = validateCccPlanningProofResultsV1(value);
  if (problems.length) refuse(problems.join("; "));
  return value;
}

export async function assertCccPlanningReviewModelRef(i: Readonly<{
  layer: AsyncDataLayer; run: CccPlanningRunCustody; producer: CccPlanningArtifactProducer; roleId: "task-reviewer" | "final-judge";
}>): Promise<Readonly<{ lineageId: string }>> {
  const p = i.producer;
  const events = await i.layer.db.execute(sql`SELECT metadata FROM project.run_audit_events
    WHERE project_id = ${i.run.projectId} AND run_id = ${i.run.runId}
      AND mutation_type = 'ccc-planning:call:terminal' AND metadata->>'attemptKey' = ${p.attemptRef ?? ""}`) as unknown as Array<{ metadata: CccPlanningNativeReviewAttempt }>;
  const match = matchCccPlanningNativeReviewAttempt({ ...i, attempts: events.map((e) => e.metadata) });
  if (!match) refuse("review model producer does not match its native settled attempt");
  return { lineageId: match.lineageId };
}

export async function readCccPlanningCertificateInputs(i: Readonly<{
  run: CccPlanningRunCustody; artifacts: CccPlanningArtifactPort;
}>): Promise<Readonly<{ specReady: CccPlanningArtifactRef; oracleSuiteHash: string; refs: readonly CccPlanningArtifactRef[] }>> {
  const records = await i.artifacts.listCccPlanningArtifacts(i.run.planningTaskId);
  const ready = records.filter((r) => r.envelope.kind === "spec_ready" && r.envelope.runRevision === i.run.revision
    && r.envelope.runId === i.run.runId && r.envelope.status === "complete");
  if (ready.length !== 1) refuse("one current spec-ready artifact is required");
  const specReady = { artifactKey: ready[0]!.key, digest: ready[0]!.envelope.outputDigest };
  const sealed = await readCccPlanningSpecReady({ ...i, specReady });
  const audit = await i.artifacts.readCccPlanningArtifact(i.run.planningTaskId, sealed.reviewed.oracleAudit.artifactKey,
    { expectedDigest: sealed.reviewed.oracleAudit.digest });
  const bundle = await i.artifacts.readCccPlanningArtifact(i.run.planningTaskId, sealed.reviewed.verifierBundle.artifactKey,
    { expectedDigest: sealed.reviewed.verifierBundle.digest });
  const hash = audit ? (JSON.parse(audit.text) as { oracleSuiteHash?: unknown }).oracleSuiteHash : null;
  if (typeof hash !== "string" || !/^[a-f0-9]{64}$/u.test(hash) || !bundle
    || hash !== sha(canonicalCccPrdJson(JSON.parse(bundle.text)))) refuse("oracle audit does not bind the sealed verifier suite");
  const acceptance = await readCccPlanningStageArtifact(i, sealed.reviewed.acceptanceCases);
  const refs = await cccPlanningRequestContextInputs(i, acceptance, [specReady, ...Object.values(sealed.reviewed)]);
  return { specReady, oracleSuiteHash: hash, refs };
}

/** FNXC:CccPlanningProofCertificate 2026-10-16-10:40: CLI completion reuses the same transaction-bound native semantic validator that gates the durable accepted transition. */
export async function readNativeCccPlanningProofCertificate(i: Readonly<{ layer: AsyncDataLayer; status: CccPlanningRunStatusV1 }>):
  Promise<Readonly<{ proofCertificateId: string; oracleSuiteHash: string }> | null> {
  try {
    const run = await getCccPlanningRunForTask(i.layer, i.status.planningTaskId);
    if (!run || run.runId !== i.status.runId || run.mode !== "build" || run.state !== "accepted" || !run.importId
      || run.revision !== i.status.revision || i.status.state !== "accepted") return null;
    const current = await inspectCccPlanningRun(i.layer, run.runId);
    if (current.pendingControl || current.unreconciled.length || current.state !== "accepted" || current.revision !== run.revision) return null;
    const c = await i.layer.transaction((tx) => readCccPlanningNativeAcceptanceWithinTransaction(tx, run));
    return c ? { proofCertificateId: c.proofCertificateId, oracleSuiteHash: c.oracleSuiteHash } : null;
  } catch (error) {
    if (error instanceof CccPlanningRefusal || error instanceof CccCampaignContextError || error instanceof SyntaxError || error instanceof TypeError) return null;
    throw error;
  }
}
