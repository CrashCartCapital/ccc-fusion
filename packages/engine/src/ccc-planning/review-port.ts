import { createHash } from "node:crypto";
import {
  assertCccRunningRuntimePermitted, canonicalCccPrdJson, cccPlanningRole, computeCccPlanningClosureDigest,
  drizzleSql as sql, getCccPlanningRunForTask,
  type AsyncDataLayer, type CccPlanningArtifactKind, type CccPlanningArtifactRef,
  type CccPlanningWorkItemFence, type CccReviewVerdict,
} from "@fusion/core";
import { PermanentError } from "../engine-errors.js";
import type { WorkflowNodeHandler } from "../workflow-graph-executor.js";
import type { CccPlanningArtifactPort, CccPlanningLedgerPort, CccPlanningSessionFactory } from "./ports.js";
import { createCccPlanningWatchedSessions, CCC_PLANNING_SESSION_WATCHDOG_MS } from "./controller.js";
import { assertCccPlanningReviewModelRef, cccPlanningProofCertificateId, readCccPlanningCertificateInputs,
  readCccPlanningSettledProofResults, type CccPlanningProofCertificateV1 } from "./proof-certificate.js";

type Open = Parameters<CccPlanningSessionFactory["open"]>[0];
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const equal = (a: unknown, b: unknown) => canonicalCccPrdJson(a) === canonicalCccPrdJson(b);
const sameInputs = (a: readonly CccPlanningArtifactRef[], b: readonly CccPlanningArtifactRef[]) =>
  computeCccPlanningClosureDigest(a) === computeCccPlanningClosureDigest(b);
function refuse(message: string): never { throw new PermanentError(message, "CCC_PLANNING_REVIEWED_BYTES_DRIFT"); }

export type CccPlanningReviewPortInput = Readonly<{
  layer: AsyncDataLayer; ledger: CccPlanningLedgerPort; artifacts: CccPlanningArtifactPort;
  sessions: CccPlanningSessionFactory; promptFor(open: Open): Promise<string>;
}>;

/** FNXC:CccPlanningReviewPort 2026-10-16-09:45: G7/G8 decorate the existing campaign proof handler. Native settled proofs and live campaign custody precede read-only cross-family review; rejection parks without an unbounded coding repair loop. */
export function createCccPlanningReviewPort(i: CccPlanningReviewPortInput): (handler: WorkflowNodeHandler) => WorkflowNodeHandler {
  return (handler) => async (node, context) => {
    const nativeFence = context.execution?.executionFence;
    const importId = nativeFence?.runId.startsWith("ccc-prd:") ? nativeFence.runId.slice("ccc-prd:".length) : null;
    if (!importId) return handler(node, context);
    const projectId = i.layer.projectId || "__legacy_unscoped__";
    const links = await i.layer.db.execute(sql`SELECT r.planning_task_id, p.campaign_manifest->>'campaignId' AS campaign_id
      FROM project.ccc_planning_runs r JOIN project.ccc_prd_imports p ON p.project_id = r.project_id AND p.import_id = r.import_id
      WHERE r.project_id = ${projectId} AND r.import_id = ${importId}`) as unknown as Array<{ planning_task_id: string; campaign_id: string }>;
    if (!links.length) return handler(node, context);
    if (links.length !== 1) refuse("campaign has ambiguous planning custody");
    const result = await handler(node, context);
    if (result.outcome !== "success") return result;
    const run = await getCccPlanningRunForTask(i.layer, links[0]!.planning_task_id);
    if (!run || run.importId !== importId || run.state !== "building") refuse("review requires the current building import");
    assertCccRunningRuntimePermitted(run);
    const status = await i.ledger.inspectCccPlanningRun(run.runId);
    if (status.pendingControl || status.unreconciled.length) refuse("review is blocked by pending control or an unsettled model call");
    if (!nativeFence!.leaseOwner || !context.execution?.originTaskId) refuse("review requires native campaign lease ownership");
    const fence: CccPlanningWorkItemFence = { kind: "campaign", ...nativeFence!, leaseOwner: nativeFence!.leaseOwner,
      originTaskId: context.execution.originTaskId };
    const patch = result.contextPatch;
    const commit = patch?.["ccc:proof:source-commit"];
    const tree = patch?.["ccc:proof:source-tree"];
    const proofIds = patch?.["ccc:proof:ids"];
    const phase = node.config?.cccProofPhase ?? (node.config?.cccProofSuite === true ? "final_integrated" : "task");
    if (typeof commit !== "string" || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u.test(commit)
      || typeof tree !== "string" || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u.test(tree)
      || !Array.isArray(proofIds) || !proofIds.length || proofIds.some((p) => typeof p !== "string")
      || phase !== "task" && phase !== "final_integrated") refuse("native proof handler did not return candidate identity");
    const taskId = context.execution.nativeTaskId;
    const semanticTaskId = context.execution.semanticTaskId;
    const entity = await i.layer.db.execute(sql`SELECT 1 FROM project.ccc_prd_import_entities
      WHERE project_id = ${projectId} AND import_id = ${importId} AND entity_type = 'task'
        AND entity_id = ${semanticTaskId} AND native_id = ${taskId}`) as unknown as unknown[];
    if (entity.length !== 1) refuse("review task differs from the native import mapping");
    const stageId = phase === "task" ? "g7" : "g8";
    const roleId = phase === "task" ? "task-reviewer" : "final-judge";
    const lineageId = phase === "task" ? `review:${semanticTaskId}` : "judge:final";
    const nodeAttemptOrdinal = context.nodeAttemptOrdinal ?? 1;
    if (![1, 2, 3].includes(nodeAttemptOrdinal)) refuse("review retry exceeds the admitted bound");
    const signal = context.signal ?? new AbortController().signal;
    signal.throwIfAborted();
    const proofResults = await readCccPlanningSettledProofResults({ layer: i.layer, importId, campaignId: links[0]!.campaign_id,
      taskId, sourceCommit: commit, sourceTree: tree, proofIds: proofIds as string[], phase, fence });
    if (proofResults.results.some((p) => p.state !== "committed" || !p.resultSuccess || p.exitCode !== 0)) refuse("candidate proof failed");
    const sealed = await readCccPlanningCertificateInputs({ run, artifacts: i.artifacts });
    const publish = async (kind: CccPlanningArtifactKind, slot: string, value: unknown, inputs: readonly CccPlanningArtifactRef[]) => {
      signal.throwIfAborted();
      const record = await i.artifacts.publishCccPlanningArtifact({ planningTaskId: run.planningTaskId, runId: run.runId,
        slot: { runRevision: run.revision, stageId, slot, version: 1 }, kind,
        contentSchema: `ccc-planning.${kind.replaceAll("_", "-")}.v1`, content: { type: "json", value }, inputs,
        producer: { kind: "controller", roleId: "controller", instanceId: `${run.runId}:${stageId}:${slot}` },
        policy: { promptVersion: "none", promptDigest: "none", toolPolicyVersion: "ccc-planning.controller.v1", toolPolicyDigest: "none" },
        status: "complete", fence: { kind: "campaign_work_item_lease", workItemId: fence.workItemId, leaseOwner: fence.leaseOwner,
          attempt: fence.attempt, runId: fence.runId as `ccc-prd:${string}` } });
      return { artifactKey: record.key, digest: record.envelope.outputDigest };
    };
    const slotHash = sha(canonicalCccPrdJson({ lineageId, commit, tree, nodeAttemptOrdinal })).slice(0, 15);
    const proofRef = await publish("proof_results", `proof${slotHash}`, proofResults, sealed.refs);
    const inputs = [...sealed.refs, proofRef];
    const records = await i.artifacts.listCccPlanningArtifacts(run.planningTaskId);
    if (stageId === "g8") {
      const reviewedLineages = new Set<string>();
      for (const r of records.filter((r) => r.envelope.kind === "task_review" && r.envelope.runRevision === run.revision)) {
        const review = await i.artifacts.readCccPlanningArtifact(run.planningTaskId, r.key, { expectedDigest: r.envelope.outputDigest });
        if (!review || r.envelope.status !== "complete" || (JSON.parse(review.text) as CccReviewVerdict).verdict !== "accept")
          refuse("G8 cannot accept an incomplete or rejected task review");
        const reviewed = await assertCccPlanningReviewModelRef({ layer: i.layer, run, producer: r.envelope.producer, roleId: "task-reviewer" });
        reviewedLineages.add(reviewed.lineageId);
        inputs.push({ artifactKey: r.key, digest: r.envelope.outputDigest });
      }
      const tasksArtifact = sealed.refs.find((r) => records.find((v) => v.key === r.artifactKey)?.envelope.kind === "task_plan");
      if (!tasksArtifact) refuse("G8 lacks the sealed task plan");
      const taskPlan = await i.artifacts.readCccPlanningArtifact(run.planningTaskId, tasksArtifact.artifactKey, { expectedDigest: tasksArtifact.digest });
      const tasks = (JSON.parse(taskPlan!.text) as { tasks: readonly { id: string }[] }).tasks;
      if (tasks.length === 0 || tasks.some((task) => !reviewedLineages.has(`review:${task.id}`))) refuse("G8 is missing an accepting task review");
    }
    const kind = stageId === "g7" ? "task_review" : "final_judgment";
    const existing = records.filter((r) => r.envelope.kind === kind && r.envelope.producer.roleId === roleId
      && r.envelope.runRevision === run.revision && sameInputs(r.envelope.inputs, inputs));
    if (existing.length > 1) refuse("review packet has ambiguous prior verdicts");
    let judgment = existing[0] ? await i.artifacts.readCccPlanningArtifact(run.planningTaskId, existing[0].key) : null;
    if (!judgment) {
      const open: Open = { run, stageId, roleId, lineageId, nodeAttemptOrdinal: nodeAttemptOrdinal as 1 | 2 | 3,
        phase: "review_proof", fence, inputs, readSnapshot: { kind: "candidate", commit, tree }, signal };
      const prompt = await i.promptFor(open);
      const sessions = createCccPlanningWatchedSessions(i.sessions, signal, { routeRefused: false }, CCC_PLANNING_SESSION_WATCHDOG_MS);
      const session = await sessions.open(open);
      try {
        const role = cccPlanningRole(roleId);
        if (session.binding.runId !== run.runId || session.binding.runRevision !== run.revision
          || session.binding.roleId !== roleId || session.binding.modelId !== role.modelId || session.binding.phase !== "review_proof"
          || role.family === cccPlanningRole("implementation-writer").family) refuse("review route drift");
        const output = await session.run(prompt);
        const submitted = await Promise.all(output.submitted.map((r) => i.artifacts.readCccPlanningArtifact(run.planningTaskId, r.artifactKey, { expectedDigest: r.digest })));
        const reviews = submitted.filter((a) => a?.record.envelope.kind === kind && a.record.envelope.stageId === stageId
          && a.record.envelope.runId === run.runId && a.record.envelope.runRevision === run.revision
          && a.record.envelope.status === "complete" && sameInputs(a.record.envelope.inputs, inputs));
        if (reviews.length !== 1 || !output.verdict || !equal(JSON.parse(reviews[0]!.text), output.verdict)) refuse("review did not publish its exact verdict and packet");
        judgment = reviews[0]!;
      } finally { await session.dispose(); }
    }
    await assertCccPlanningReviewModelRef({ layer: i.layer, run, producer: judgment.record.envelope.producer, roleId });
    const verdict = JSON.parse(judgment.text) as CccReviewVerdict;
    if (verdict.verdict !== "accept" || verdict.findings.some((f) => f.severity === "blocking"))
      throw new PermanentError("Campaign review rejected the candidate; coding repair was not run", "CCC_PLANNING_REVIEW_REJECTED");
    const judgmentRef = { artifactKey: judgment.record.key, digest: judgment.record.envelope.outputDigest };
    if (stageId === "g8") {
      const current = await i.ledger.inspectCccPlanningRun(run.runId);
      assertCccRunningRuntimePermitted(run);
      if (current.state !== "building" || current.revision !== run.revision || current.pendingControl || current.unreconciled.length)
        refuse("final review lost current building custody");
      const roots = [judgmentRef, proofRef, sealed.specReady];
      const closure = await i.artifacts.resolveCccPlanningInputClosure(run.planningTaskId, roots);
      const content: Omit<CccPlanningProofCertificateV1, "proofCertificateId"> = {
        schema: "ccc-planning.proof-certificate.v1", projectId: run.projectId, runId: run.runId, runRevision: run.revision,
        importId, campaignId: links[0]!.campaign_id, nativeTaskId: taskId, candidate: { commit, tree },
        oracleSuiteHash: sealed.oracleSuiteHash, specReady: sealed.specReady, proofResults: proofRef,
        finalJudgment: judgmentRef, modelRef: judgment.record.envelope.producer, closure,
        closureDigest: computeCccPlanningClosureDigest(closure),
      };
      const proofCertificateId = cccPlanningProofCertificateId(content);
      await publish("proof_certificate", "certificate", { ...content, proofCertificateId }, roots);
      return { ...result, contextPatch: { ...result.contextPatch, "ccc:planning:proof-certificate-id": proofCertificateId } };
    }
    return result;
  };
}
