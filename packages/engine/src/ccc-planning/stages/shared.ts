import { createHash } from "node:crypto";
import {
  CccPlanningRefusal, cccPlanningRole, computeCccPlanningClosureDigest, isCccPlanningArtifactProvenanceAllowed, type CccPlanningArtifactContent, type CccPlanningArtifactKind,
  type CccPlanningArtifactRef, type CccPlanningArtifactStatus, type CccPlanningRoleId, type CccPlanningStageId,
  type CccReviewVerdict,
} from "@fusion/core";
import { loadNativeCccPlanningProvenance } from "../native-technical-proof.js";
import { cccPlanningObjectionsFromVerdict } from "../objections.js";
import type { CccPlanningArtifactPort, CccPlanningSessionFactory, CccPlanningStageContext } from "../ports.js";

export type CccPlanningStageOpen = Parameters<CccPlanningSessionFactory["open"]>[0];
export type CccPlanningPromptDeps = Readonly<{ promptFor(open: CccPlanningStageOpen): Promise<string> }>;
export type CccPlanningStageArtifact = NonNullable<Awaited<ReturnType<CccPlanningArtifactPort["readCccPlanningArtifact"]>>>;
export const cccPlanningSha256 = (value: string | Uint8Array): string => createHash("sha256").update(value).digest("hex");
export const cccPlanningArtifactRef = (value: CccPlanningStageArtifact): CccPlanningArtifactRef => ({ artifactKey: value.record.key, digest: value.record.envelope.outputDigest });

/* FNXC:CccPlanningStages 2026-10-16-09:17: Stage reads pin the stored bytes and current run/revision before sealing an explicit packet. Immutable admission roots, validated operator answers and narrowly bound controller technical qualification survive revisions. Historical questions remain provenance, never current model inputs. */
export async function readCccPlanningStageArtifact(ctx: Pick<CccPlanningStageContext, "run" | "artifacts">, ref: CccPlanningArtifactRef): Promise<CccPlanningStageArtifact> {
  const value = await ctx.artifacts.readCccPlanningArtifact(ctx.run.planningTaskId, ref.artifactKey, { expectedDigest: ref.digest });
  if (!value) throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_INPUT_UNPUBLISHED", `artifact ${ref.artifactKey} is absent`);
  const e = value.record.envelope;
  if (e.runId !== ctx.run.runId) throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_RUN_MISMATCH", `artifact ${ref.artifactKey} belongs to another run`);
  if (cccPlanningSha256(value.text) !== ref.digest) throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_DIGEST_MISMATCH", `artifact ${ref.artifactKey} bytes drifted`);
  if (e.runRevision !== ctx.run.revision || e.kind === "operator_answer") {
    const artifacts = await loadNativeCccPlanningProvenance({ ...ctx, values: [value] });
    if (!isCccPlanningArtifactProvenanceAllowed({ run: ctx.run, value, artifacts, usage: "current-input" }))
      throw new CccPlanningRefusal("CCC_PLANNING_REVISION_STALE", `artifact ${ref.artifactKey} is not a current input in revision ${ctx.run.revision}`);
  }
  return value;
}

export async function listCccPlanningStageArtifacts(ctx: Pick<CccPlanningStageContext, "run" | "artifacts">): Promise<CccPlanningStageArtifact[]> {
  const records = await ctx.artifacts.listCccPlanningArtifacts(ctx.run.planningTaskId);
  const current = records.filter((r) => r.envelope.runRevision === ctx.run.revision || r.envelope.stageId === "admission" && r.envelope.runRevision === 1);
  for (const record of records.filter((r) => r.envelope.runRevision < ctx.run.revision
    && (r.envelope.kind === "operator_answer" || r.envelope.runRevision === 1 && r.envelope.stageId === "preflight"))) {
    const value = await ctx.artifacts.readCccPlanningArtifact(ctx.run.planningTaskId, record.key, { expectedDigest: record.envelope.outputDigest });
    if (!value) continue;
    const artifacts = await loadNativeCccPlanningProvenance({ ...ctx, values: [value] });
    if (isCccPlanningArtifactProvenanceAllowed({ run: ctx.run, value, artifacts, usage: "current-input" })) current.push(record);
  }
  return Promise.all(current.map((record) => readCccPlanningStageArtifact(ctx, { artifactKey: record.key, digest: record.envelope.outputDigest })));
}

export function latestCccPlanningArtifact(values: readonly CccPlanningStageArtifact[], kind: CccPlanningArtifactKind,
  roleId?: CccPlanningRoleId | "controller", stageId?: CccPlanningStageId): CccPlanningStageArtifact | undefined {
  return values.filter(({ record: { envelope: e } }) => e.kind === kind && (roleId === undefined || e.producer.roleId === roleId)
    && (stageId === undefined || e.stageId === stageId)).sort((a, b) => b.record.envelope.version - a.record.envelope.version || b.record.key.localeCompare(a.record.key))[0];
}

export function requireCccPlanningArtifact(values: readonly CccPlanningStageArtifact[], kind: CccPlanningArtifactKind,
  roleId?: CccPlanningRoleId | "controller", stageId?: CccPlanningStageId): CccPlanningStageArtifact {
  const value = latestCccPlanningArtifact(values, kind, roleId, stageId);
  if (!value || value.record.envelope.status !== "complete") throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_INPUT_UNPUBLISHED", `complete ${kind} from ${roleId ?? "any role"} is required`);
  return value;
}

export function parseCccPlanningArtifactJson<T = unknown>(value: CccPlanningStageArtifact): T {
  try { return JSON.parse(value.text) as T; }
  catch { throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_ENVELOPE_INVALID", `artifact ${value.record.key} is not JSON`); }
}

export function assertCccPlanningArtifactInputs(value: CccPlanningStageArtifact, inputs: readonly CccPlanningArtifactRef[]): void {
  if (computeCccPlanningClosureDigest(value.record.envelope.inputs) !== computeCccPlanningClosureDigest(inputs)) {
    throw new CccPlanningRefusal("CCC_PLANNING_REVIEWED_BYTES_DRIFT", `artifact ${value.record.key} does not bind the expected packet`);
  }
}

/** A failing branch cannot return stage custody while another branch still owns a session. */
export async function settleCccPlanningStageBranches<T>(branches: readonly Promise<T>[]): Promise<T[]> {
  const results = await Promise.allSettled(branches);
  const failure = results.find((result) => result.status === "rejected");
  if (failure?.status === "rejected") throw failure.reason;
  return results.map((result) => (result as PromiseFulfilledResult<T>).value);
}

export async function publishCccPlanningControllerArtifact(ctx: CccPlanningStageContext, input: Readonly<{
  kind: CccPlanningArtifactKind; slot: string; contentSchema: string; content: CccPlanningArtifactContent;
  inputs: readonly CccPlanningArtifactRef[]; status?: CccPlanningArtifactStatus; version?: number;
}>): Promise<CccPlanningArtifactRef> {
  ctx.signal.throwIfAborted();
  for (const ref of input.inputs) await readCccPlanningStageArtifact(ctx, ref);
  const record = await ctx.artifacts.publishCccPlanningArtifact({ planningTaskId: ctx.run.planningTaskId, runId: ctx.run.runId,
    slot: { runRevision: ctx.run.revision, stageId: ctx.stageId, slot: input.slot, version: input.version ?? 1 },
    kind: input.kind, contentSchema: input.contentSchema, content: input.content, inputs: input.inputs,
    producer: { kind: "controller", roleId: "controller", instanceId: `controller:r${ctx.run.revision}:${ctx.stageId}` },
    policy: { promptVersion: "none", promptDigest: "none", toolPolicyVersion: "ccc-planning.controller.v1", toolPolicyDigest: "none" },
    status: input.status ?? "complete", fence: { kind: "work_item_lease", workItemId: ctx.fence.workItemId,
      leaseOwner: ctx.fence.leaseOwner, attempt: ctx.fence.attempt, runId: ctx.run.runId },
  });
  return { artifactKey: record.key, digest: record.envelope.outputDigest };
}

export async function runCccPlanningStageRole(ctx: CccPlanningStageContext, deps: CccPlanningPromptDeps,
  input: Readonly<{ roleId: CccPlanningRoleId; inputs: readonly CccPlanningArtifactRef[]; lineageId?: string; nodeAttemptOrdinal?: 1 | 2 | 3 }>):
  Promise<Readonly<{ submitted: readonly CccPlanningStageArtifact[]; verdict: CccReviewVerdict | null }>> {
  ctx.signal.throwIfAborted();
  for (const ref of input.inputs) await readCccPlanningStageArtifact(ctx, ref);
  const role = cccPlanningRole(input.roleId);
  if (role.phase === "implementation") throw new CccPlanningRefusal("CCC_PLANNING_ROUTE_NOT_ADMITTED", "planning stage cannot open an implementation writer");
  const open: CccPlanningStageOpen = { run: ctx.run, stageId: ctx.stageId, roleId: input.roleId,
    lineageId: input.lineageId ?? `${ctx.stageId}:${input.roleId}`, nodeAttemptOrdinal: input.nodeAttemptOrdinal ?? 1,
    phase: role.phase, fence: ctx.fence, inputs: [...input.inputs], readSnapshot: { kind: "admitted-base" }, signal: ctx.signal };
  const prompt = await deps.promptFor(open);
  const session = await ctx.sessions.open(open);
  const unregister = ctx.descendants.register({ id: `${open.lineageId}:${open.nodeAttemptOrdinal}`, cancel: () => session.dispose() });
  try {
    const b = session.binding;
    if (b.runId !== ctx.run.runId || b.runRevision !== ctx.run.revision || b.roleId !== input.roleId || b.modelId !== role.modelId || b.stageId !== ctx.stageId) {
      throw new CccPlanningRefusal("CCC_PLANNING_ROUTE_NOT_ADMITTED", `session binding drift for ${input.roleId}`);
    }
    const result = await session.run(prompt);
    const submitted = await Promise.all(result.submitted.map((ref) => readCccPlanningStageArtifact(ctx, ref)));
    if (submitted.some(({ record: { envelope: e } }) => e.stageId !== ctx.stageId || e.producer.kind !== "model" || e.producer.roleId !== input.roleId)) {
      throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_RUN_MISMATCH", "session returned another role's publication");
    }
    for (const value of submitted) assertCccPlanningArtifactInputs(value, input.inputs);
    return { submitted, verdict: result.verdict };
  } finally {
    let confirmed = false;
    try { await session.dispose(); confirmed = true; } finally { unregister(confirmed); }
  }
}

/** Verdict-derived objections are controller-owned and durably name the exact reviewed bytes. */
export async function publishCccPlanningVerdictObjections(ctx: CccPlanningStageContext, verdict: CccReviewVerdict,
  reviewerRoleId: CccPlanningRoleId, reviewed: CccPlanningStageArtifact, inputs: readonly CccPlanningArtifactRef[]): Promise<CccPlanningArtifactRef[]> {
  const reviewedRef = cccPlanningArtifactRef(reviewed);
  const objections = cccPlanningObjectionsFromVerdict(verdict, { stageId: ctx.stageId, reviewerRoleId, reviewedRef });
  return Promise.all(objections.map((objection, index) => publishCccPlanningControllerArtifact(ctx, {
    kind: "objection", slot: `o${cccPlanningSha256(`${reviewerRoleId}:${reviewedRef.artifactKey}:${reviewedRef.digest}:${computeCccPlanningClosureDigest(inputs)}:${index}`).slice(0, 19)}`,
    contentSchema: "ccc-planning.objection.v1", content: { type: "json", value: objection }, inputs,
  })));
}
