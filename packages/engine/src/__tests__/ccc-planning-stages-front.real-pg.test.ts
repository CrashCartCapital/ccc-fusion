import { createHash } from "node:crypto";
import dns from "node:dns";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import {
  cccPlanningBindingHash, cccPlanningRole, cccPlanningTurnKey, drizzleSql as sql,
  getCccPlanningRunForTask, type CccPlanningArtifactKind, type CccPlanningArtifactRef,
  type CccPlanningArtifactStatus, type CccPlanningRouteBinding, type CccReviewVerdict,
} from "@fusion/core";
import { createSharedPgTaskStoreTestHarness, pgDescribe } from "../../../core/src/__test-utils__/pg-test-harness.js";
import { cccPlanningRuns } from "../../../core/src/postgres/schema/ccc-planning.js";
import { createCccPlanningDescendantRegistry } from "../ccc-planning/controller.js";
import { createCccPlanningArtifactPort, createCccPlanningLedgerPort, type CccPlanningSessionFactory, type CccPlanningStageContext } from "../ccc-planning/ports.js";
import { createCccPlanningFrontStages } from "../ccc-planning/stages/preflight.js";
import { createCccPlanningResearchTools } from "../ccc-planning/stages/research.js";
import { cccPlanningSourcePolicySha256, canonicalCccPrdJson } from "@fusion/core";
import { cccPlanningArtifactRef, publishCccPlanningVerdictObjections, readCccPlanningStageArtifact } from "../ccc-planning/stages/shared.js";

const PROJECT = "__legacy_unscoped__";
const NOW = "2026-10-16T12:00:00.000Z";
const FAR = "2999-01-01T00:00:00.000Z";
const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const sourceIo = vi.hoisted(() => ({ active: false, requests: 0, body: "The native fetch fixture prints hello." }));
// Only HTTPS I/O is replaced. C5's allowlist, DNS policy, byte processing, native L1 grant and A1 publication run unchanged.
vi.mock("node:https", async (original) => {
  const actual = await original<typeof import("node:https")>();
  const { EventEmitter } = await import("node:events");
  return { ...actual, request: (_options: unknown, callback: (response: unknown) => void) => {
    if (!sourceIo.active) throw new Error("ST1 forbids unexpected network requests");
    const request = Object.assign(new EventEmitter(), { end: () => {
      sourceIo.requests++;
      const response = Object.assign(new EventEmitter(), { statusCode: 200, headers: { "content-type": "text/plain" }, destroy: () => undefined });
      queueMicrotask(() => { callback(response); queueMicrotask(() => { response.emit("data", Buffer.from(sourceIo.body)); response.emit("end"); }); });
    } });
    return request;
  } };
});
type Open = Parameters<CccPlanningSessionFactory["open"]>[0];
type Submission = Readonly<{ kind: CccPlanningArtifactKind; content: unknown; status?: CccPlanningArtifactStatus }>;
type Script = (open: Open) => Promise<readonly Submission[] | CccReviewVerdict>;

pgDescribe("front planning stages (ST1, PostgreSQL)", () => {
  const h = createSharedPgTaskStoreTestHarness({ prefix: "fusion_st1" });
  beforeAll(h.beforeAll);
  beforeEach(h.beforeEach);
  afterAll(h.afterAll);
  let serial = 0;

  async function seed(requestText = "Print the hello message.") {
    serial++;
    const taskId = `ST1-${serial}`;
    const runId = `ccc-plan:${sha(taskId).slice(0, 24)}`;
    const workItemId = `st1-item-${serial}`;
    await h.adminDb().execute(sql`INSERT INTO project.tasks (project_id,id,description,"column",lineage_id,created_at,updated_at)
      VALUES (${PROJECT},${taskId},${requestText},'todo',${runId},${NOW},${NOW})`);
    await h.adminDb().insert(cccPlanningRuns).values({
      projectId: PROJECT, runId, planningTaskId: taskId, mode: "spec", budgetProfile: "standard", roleProfile: "full-v2",
      policyVersion: "ccc-planning.budget-policy.v1", policyDigest: sha("policy"), requestDigest: sha(requestText), requestBytes: Buffer.byteLength(requestText),
      targetRepository: "/private/tmp/st1-target", admittedBase: "b".repeat(40), grantDigest: sha("grant"),
      authorityReceiptSha256: sha(runId), authorityReceiptJson: JSON.stringify({ runId }), runtimeDistManifestSha256: sha("runtime"),
      state: "admitted", deadlineAt: FAR, planningAllocation: 1536, implementationAllocation: 0, reviewProofAllocation: 0,
      researchFetchAllocation: 24, researchBytesAllocation: 25_165_824, createdAt: NOW, updatedAt: NOW,
    });
    await h.adminDb().execute(sql`INSERT INTO project.workflow_work_items
      (project_id,id,run_id,task_id,node_id,kind,state,attempt,lease_owner,lease_expires_at,created_at,updated_at)
      VALUES (${PROJECT},${workItemId},${runId},${taskId},'preflight','task','running',1,'st1-owner',${FAR},${NOW},${NOW})`);
    const run = (await getCccPlanningRunForTask(h.layer(), taskId))!;
    const artifacts = createCccPlanningArtifactPort(h.layer());
    const ledger = createCccPlanningLedgerPort(h.layer());
    const fence = { kind: "planning", workItemId, runId, attempt: 1, leaseOwner: "st1-owner", originTaskId: taskId } as const;
    const opens: Open[] = [];
    let disposed = 0;
    let onDispose: ((open: Open) => void) | undefined;
    let script: Script = cleanScript;
    async function publish(kind: CccPlanningArtifactKind, content: unknown, stageId: Open["stageId"], roleId?: Open["roleId"], inputs: readonly CccPlanningArtifactRef[] = [], status: CccPlanningArtifactStatus = "complete") {
      const records = await artifacts.listCccPlanningArtifacts(taskId);
      const n = records.filter((r) => r.envelope.stageId === stageId && r.envelope.kind === kind && r.envelope.producer.roleId === (roleId ?? "controller")).length + 1;
      const record = await artifacts.publishCccPlanningArtifact({
        planningTaskId: taskId, runId, slot: { runRevision: run.revision, stageId, slot: `${roleId?.replaceAll("-", "").slice(0, 11) ?? "ctrl"}${kind.replaceAll("_", "").slice(0, 5)}${n}`, version: 1 },
        kind, contentSchema: `ccc-planning.${kind.replaceAll("_", "-")}.v1`,
        content: typeof content === "string" ? { type: "text", bytes: Buffer.from(content) } : { type: "json", value: content }, inputs,
        producer: roleId ? { kind: "model", roleId, instanceId: `fixture:${roleId}`, requestedModel: cccPlanningRole(roleId).modelId, resolvedModel: cccPlanningRole(roleId).modelId, routeReceiptDigest: sha("route") }
          : { kind: "controller", roleId: "controller", instanceId: "controller:st1" },
        policy: { promptVersion: "fixture", promptDigest: sha("prompt"), toolPolicyVersion: "fixture", toolPolicyDigest: sha("tools") },
        status, fence: stageId === "admission" ? { kind: "admission" } : { kind: "work_item_lease", workItemId, leaseOwner: fence.leaseOwner, attempt: 1, runId },
      });
      return { artifactKey: record.key, digest: record.envelope.outputDigest };
    }
    const sessions: CccPlanningSessionFactory = { open: async (open) => {
      opens.push(open);
      const role = cccPlanningRole(open.roleId);
      const base: Omit<CccPlanningRouteBinding, "bindingHash"> = {
        kind: "ccc-planning-route.v1", projectId: PROJECT, runId, runRevision: run.revision, taskId, stageId: open.stageId,
        roleId: open.roleId, roleClass: role.roleClass, lineageId: open.lineageId, nodeAttemptOrdinal: open.nodeAttemptOrdinal, phase: open.phase,
        providerId: `ccc-${role.family}`, modelId: role.modelId, transport: "pi", receiptAdapterId: "terminal-route-sse-comments.v1",
        toolsetDigest: sha("tools"), promptDigest: sha("prompt"), policyDigest: sha("policy"), grantDigest: sha("grant"),
      };
      const binding = { ...base, bindingHash: cccPlanningBindingHash(base) };
      return { binding, dispose: async () => { disposed++; onDispose?.(open); }, run: async () => {
        const turnKey = cccPlanningTurnKey({ projectId: PROJECT, runId, revision: run.revision, stageId: open.stageId, roleId: open.roleId, lineageId: open.lineageId, nodeAttemptOrdinal: open.nodeAttemptOrdinal });
        const permit = await ledger.admitCccPlanningDispatch({ binding, turnKey, dispatchKey: "pi-stream:1", fence, preflight: open.preflight ?? false });
        if (permit.kind !== "dispatch-permit") throw new Error("fixture dispatch not permitted");
        const s = permit.scope;
        await ledger.settleCccPlanningCall({ ...s, outcome: "committed", evidenceDigest: sha(s.attemptKey), observerId: "st1-fixture",
          effectiveRoute: { effectiveProvider: binding.providerId, effectiveModel: binding.modelId, usage: { inputTokens: 2, outputTokens: 2 }, cost: { kind: "unknown", reason: "subscription" }, receiptSource: "stream-usage", omniRoute: { final: { provider: role.family, model: role.modelId.split("/")[1]! } } } });
        const result = await script(open);
        const submitted: CccPlanningArtifactRef[] = [];
        if (Array.isArray(result)) {
          for (const entry of result) submitted.push(await publish(entry.kind, entry.content, open.stageId, open.roleId, open.inputs, entry.status));
          return { submitted, verdict: null };
        }
        const verdict = result as CccReviewVerdict;
        const kind = open.roleId === "acceptance-reviewer" ? "acceptance_review" : "design_review";
        submitted.push(await publish(kind, verdict, open.stageId, open.roleId, open.inputs));
        return { submitted, verdict };
      } };
    } };
    const context = (stageId: CccPlanningStageContext["stageId"]): CccPlanningStageContext => ({ run, stageId, fence, ledger, artifacts, sessions, signal: new AbortController().signal, descendants: createCccPlanningDescendantRegistry() });
    const requestRef = await publish("original_request", requestText, "admission");
    await h.adminDb().execute(sql`UPDATE project.ccc_planning_runs SET state='running' WHERE run_id=${runId}`);
    const stages = createCccPlanningFrontStages({ promptFor: async (open) => JSON.stringify({ role: open.roleId, inputs: open.inputs }), runPreflight: async () => {
      const ref = await publish("tool_fidelity_receipt", { schema: "ccc-tool-fidelity.v1", passed: true, preflightSpent: 0 }, "preflight");
      return { kind: "committed", artifactKeys: [ref.artifactKey] };
    } });
    return { run, requestRef, context, stages, opens, publish, artifacts, ledger, setScript: (next: Script) => { script = next; }, onDispose: (callback: (open: Open) => void) => { onDispose = callback; }, disposed: () => disposed };
  }

  const cases = { schema: "ccc-planning.acceptance-cases.v1", cases: [{ id: "AC-1", statement: "Print hello.", requestQuotes: ["Print the hello message."] }], exclusions: [] };
  async function cleanScript(open: Open): ReturnType<Script> {
    if (open.roleId === "intent-assessor") return [{ kind: "acceptance_cases", content: cases }];
    if (open.roleId === "researcher") return [{ kind: "research_evidence", content: "Repository facts: src/cli.ts is the entry point.\nPublic facts: none.\nUnknowns: none." }];
    if (open.roleId === "source-verifier") return [{ kind: "source_verification", content: { schema: "ccc-planning.source-verification.v1", claims: [], unchecked: [] } }];
    if (open.roleId === "designer-a" || open.roleId === "designer-b") return [{ kind: "design_alternative", content: `Design ${open.roleId}: print hello from src/cli.ts.` }];
    return { verdict: "accept", findings: [] };
  }
  async function toDesign(f: Awaited<ReturnType<typeof seed>>) {
    for (const id of ["preflight", "intent", "research"] as const) expect((await f.stages[id](f.context(id))).kind).toBe("committed");
  }

  it("ST1 clean script publishes all front artifacts and replay reserves no new calls", async () => {
    const f = await seed();
    for (const id of ["preflight", "intent", "research", "design", "design-review"] as const) expect((await f.stages[id](f.context(id))).kind).toBe("committed");
    const records = await f.artifacts.listCccPlanningArtifacts(f.run.planningTaskId);
    expect(records.map((r) => r.envelope.kind)).toEqual(expect.arrayContaining(["acceptance_cases", "acceptance_review", "research_evidence", "source_verification", "design_alternative", "design_review"]));
    const calls = f.opens.length;
    expect(calls).toBe(8);
    expect((await f.ledger.inspectCccPlanningRun(f.run.runId)).budgets.planning.spent).toBe(calls);
    for (const id of ["preflight", "intent", "research", "design", "design-review"] as const) await f.stages[id](f.context(id));
    expect(f.opens).toHaveLength(calls);
    expect(f.disposed()).toBe(calls);
  });

  it("ST1 refuses unbound decision context from a custom session on publication and replay", async () => {
    const f = await seed();
    const question = { schema: "ccc-planning.decision-request.v1", question: "Which output?", options: ["stdout", "file"],
      context: [{ ...f.requestRef, digest: "0".repeat(64) }] };
    f.setScript(async () => [{ kind: "decision_request", content: question }]);
    await expect(f.stages.intent(f.context("intent"))).rejects.toMatchObject({ code: "CCC_PLANNING_ARTIFACT_ENVELOPE_INVALID" });
    const dispatched = f.opens.length;
    await expect(f.stages.intent(f.context("intent"))).rejects.toMatchObject({ code: "CCC_PLANNING_ARTIFACT_ENVELOPE_INVALID" });
    expect(f.opens).toHaveLength(dispatched);
  });

  it("ST1 ambiguous intent parks on a durable question and does not skip it on replay", async () => {
    const f = await seed();
    f.setScript(async () => [{ kind: "decision_request", content: { schema: "ccc-planning.decision-request.v1", question: "Which output?", options: ["stdout", "file"], context: [] } }]);
    const outcome = await f.stages.intent(f.context("intent"));
    expect(outcome).toMatchObject({ kind: "awaiting-intent", decisionId: expect.stringMatching(/^ccc-plan-decision-r001-[a-f0-9]{16}$/) });
    expect(await f.stages.intent(f.context("intent"))).toEqual(outcome);
    expect(f.opens).toHaveLength(1);
    await f.ledger.transitionCccPlanningRunState({ runId: f.run.runId, from: "running", to: "awaiting_intent", stateCode: "CCC_PLANNING_AWAITING_INTENT", fence: f.context("intent").fence });
    const status = await f.ledger.inspectCccPlanningRun(f.run.runId);
    expect(status.stateCode).toBe("CCC_PLANNING_AWAITING_INTENT");
    expect(status.awaitingDecision).not.toBeNull();
    await f.ledger.answerCccPlanningDecision({ runId: f.run.runId, decisionId: status.awaitingDecision!.decisionId, answer: "stdout", actor: "operator" });
    expect((await f.ledger.inspectCccPlanningRun(f.run.runId)).state).toBe("running");
  });

  it("ST1 research refuses a public URL without a stored citation", async () => {
    const f = await seed(); await f.stages.intent(f.context("intent"));
    f.setScript(async (open) => open.roleId === "researcher" ? [{ kind: "research_evidence", content: "Use https://example.com/api because it supports hello." }] : cleanScript(open));
    await expect(f.stages.research(f.context("research"))).rejects.toMatchObject({ code: "CCC_PLANNING_ARTIFACT_INPUT_UNPUBLISHED" });
    expect(f.opens.map((o) => o.roleId)).not.toContain("source-verifier");
  });

  it("ST1 designers run concurrently with separate sealed inputs", async () => {
    const f = await seed(); await toDesign(f);
    let release!: () => void;
    const first = new Promise<void>((resolve) => { release = resolve; });
    f.setScript(async (open) => {
      if (open.roleId === "designer-a") await first;
      if (open.roleId === "designer-b") release();
      return cleanScript(open);
    });
    expect((await f.stages.design(f.context("design"))).kind).toBe("committed");
    const designers = f.opens.filter((o) => o.stageId === "design");
    expect(designers.map((o) => o.roleId).sort()).toEqual(["designer-a", "designer-b"]);
    expect(designers[0]!.inputs).toEqual(designers[1]!.inputs);
    expect(designers.every((o) => o.inputs.every((r) => !r.artifactKey.includes("-design-")))).toBe(true);
  });

  it("ST1 both infeasible designs reject without admitting reviews", async () => {
    const f = await seed(); await toDesign(f);
    f.setScript(async () => [{ kind: "design_alternative", content: "The request cannot be met.", status: "infeasible" }]);
    expect(await f.stages.design(f.context("design"))).toEqual({ kind: "rejected", code: "CCC_PLANNING_DESIGN_INFEASIBLE" });
  });

  it("ST1 design rejection publishes objections in the review stage with only its design", async () => {
    const f = await seed(); await toDesign(f); await f.stages.design(f.context("design"));
    f.setScript(async (open) => open.roleId === "design-a-reviewer" ? { verdict: "reject", findings: [{ severity: "blocking", ref: { kind: "counterexample", text: "No output on a fresh repo" }, summary: "Missing entry point." }] } : cleanScript(open));
    expect((await f.stages["design-review"](f.context("design-review"))).kind).toBe("committed");
    const records = await f.artifacts.listCccPlanningArtifacts(f.run.planningTaskId);
    const objection = records.find((r) => r.envelope.kind === "objection");
    expect(objection?.envelope).toMatchObject({ stageId: "design-review", producer: { kind: "controller" }, status: "complete" });
    for (const open of f.opens.filter((o) => o.stageId === "design-review")) {
      const designInputs = records.filter((r) => open.inputs.some((ref) => ref.artifactKey === r.key) && r.envelope.kind === "design_alternative");
      expect(designInputs).toHaveLength(1);
      expect(designInputs[0]!.envelope.producer.roleId).toBe(open.roleId === "design-a-reviewer" ? "designer-a" : "designer-b");
    }
  });

  it("ST1 preflight failure delegates the trusted native runner and preserves its block", async () => {
    const f = await seed();
    let entered = 0;
    const stages = createCccPlanningFrontStages({ promptFor: async () => "probe", runPreflight: async () => { entered++; return { kind: "blocked", state: "blocked_provider", code: "CCC_PROVIDER_PIN_DRIFT" }; } });
    expect(await stages.preflight(f.context("preflight"))).toEqual({ kind: "blocked", state: "blocked_provider", code: "CCC_PROVIDER_PIN_DRIFT" });
    expect(entered).toBe(1);
  });

  it("ST1 a completed receipt cannot replay when its preflight spend disagrees with PostgreSQL", async () => {
    const f = await seed();
    await f.publish("tool_fidelity_receipt", { schema: "ccc-tool-fidelity.v1", passed: true, preflightSpent: 99 }, "preflight");
    await expect(f.stages.preflight(f.context("preflight"))).rejects.toMatchObject({ code: "CCC_PLANNING_ARTIFACT_ENVELOPE_INVALID" });
    expect((await f.ledger.inspectCccPlanningRun(f.run.runId)).budgets.planning.preflightSpent).toBe(0);
  });

  it("ST1 an acceptance review over different inputs cannot complete intent", async () => {
    const f = await seed();
    await f.publish("acceptance_cases", cases, "intent", "intent-assessor", [f.requestRef]);
    await f.publish("acceptance_review", { verdict: "accept", findings: [] }, "intent", "acceptance-reviewer", []);
    await expect(f.stages.intent(f.context("intent"))).rejects.toMatchObject({ code: "CCC_PLANNING_REVIEWED_BYTES_DRIFT" });
    expect(f.opens).toHaveLength(0);
  });

  it("ST1 partial intent after an answer runs the assessor and independent critic", async () => {
    const f = await seed();
    f.setScript(async () => [{ kind: "decision_request", content: { schema: "ccc-planning.decision-request.v1", question: "Which output?", options: ["stdout", "file"], context: [] } }]);
    await f.stages.intent(f.context("intent"));
    await f.ledger.transitionCccPlanningRunState({ runId: f.run.runId, from: "running", to: "awaiting_intent", stateCode: "CCC_PLANNING_AWAITING_INTENT", fence: f.context("intent").fence });
    const status = await f.ledger.inspectCccPlanningRun(f.run.runId);
    await f.ledger.answerCccPlanningDecision({ runId: f.run.runId, decisionId: status.awaitingDecision!.decisionId, answer: "stdout", actor: "operator" });
    Object.assign(f.run, (await getCccPlanningRunForTask(h.layer(), f.run.planningTaskId))!);
    f.setScript(cleanScript);
    expect((await f.stages.intent(f.context("intent"))).kind).toBe("committed");
    expect(f.opens.map((o) => o.roleId)).toEqual(["intent-assessor", "intent-assessor", "acceptance-reviewer"]);
    expect(f.opens[1]!.inputs.some((r) => r.artifactKey.includes("-operator-"))).toBe(true);
    expect(f.opens[2]!.inputs).toEqual(expect.arrayContaining(f.opens[1]!.inputs));
  });

  async function answerOutputQuestion(f: Awaited<ReturnType<typeof seed>>) {
    f.setScript(async () => [{ kind: "decision_request", content: { schema: "ccc-planning.decision-request.v1", question: "Which output?", options: ["Print JSON.", "Print text."], context: [] } }]);
    await f.stages.intent(f.context("intent"));
    await f.ledger.transitionCccPlanningRunState({ runId: f.run.runId, from: "running", to: "awaiting_intent", stateCode: "CCC_PLANNING_AWAITING_INTENT", fence: f.context("intent").fence });
    const status = await f.ledger.inspectCccPlanningRun(f.run.runId);
    const answer = await f.ledger.answerCccPlanningDecision({ runId: f.run.runId, decisionId: status.awaitingDecision!.decisionId, answer: "Print JSON.", actor: "operator" });
    Object.assign(f.run, (await getCccPlanningRunForTask(h.layer(), f.run.planningTaskId))!);
    const record = (await f.artifacts.listCccPlanningArtifacts(f.run.planningTaskId)).find((r) => r.key === answer.answerArtifactKey)!;
    return { artifactKey: record.key, digest: record.envelope.outputDigest };
  }

  it("ST1 answered intent accepts a new answer quote and seals the answer for its independent critic", async () => {
    const f = await seed("Add the requested command.");
    const answer = await answerOutputQuestion(f);
    const answeredCases = { ...cases, cases: [{ id: "AC-1", statement: "The command prints JSON.", requestQuotes: ["Print JSON."] }] };
    f.setScript(async (open) => open.roleId === "intent-assessor" ? [{ kind: "acceptance_cases", content: answeredCases }] : cleanScript(open));
    expect((await f.stages.intent(f.context("intent"))).kind).toBe("committed");
    const assessor = f.opens.filter((o) => o.roleId === "intent-assessor").at(-1)!;
    const critic = f.opens.find((o) => o.roleId === "acceptance-reviewer")!;
    expect(assessor.inputs).toEqual([f.requestRef, answer]);
    expect(critic.inputs).toEqual([f.requestRef, answer, expect.objectContaining({ artifactKey: expect.stringContaining("-intent-") })]);
    const records = await f.artifacts.listCccPlanningArtifacts(f.run.planningTaskId);
    const original = await f.artifacts.readCccPlanningArtifact(f.run.planningTaskId, f.requestRef.artifactKey);
    expect(original?.text).toBe("Add the requested command.");
    expect(critic.inputs.some((ref) => records.find((r) => r.key === ref.artifactKey)?.envelope.kind === "decision_request")).toBe(false);
    const calls = f.opens.length;
    expect((await f.stages.intent(f.context("intent"))).kind).toBe("committed");
    expect(f.opens).toHaveLength(calls);
    for (const stageId of ["research", "design", "design-review"] as const) expect((await f.stages[stageId](f.context(stageId))).kind).toBe("committed");
    for (const role of ["researcher", "designer-a", "designer-b", "design-a-reviewer", "design-b-reviewer"] as const) {
      const open = f.opens.find((o) => o.roleId === role)!;
      expect(open.inputs, role).toContainEqual(answer);
      expect(open.inputs, role).toContainEqual(f.requestRef);
      expect(open.inputs.some((ref) => ref.artifactKey.includes("-operator-") && ref.artifactKey !== answer.artifactKey)).toBe(false);
    }
  });

  it("ST1 answered intent refuses controller labels and answer metadata as operator quotes", async () => {
    for (const quote of ["ccc-planning.operator-answer.v1", "Operator answer (packet/", "Add the requested command.\n\nPrint JSON."]) {
      const f = await seed("Add the requested command.");
      await answerOutputQuestion(f);
      f.setScript(async () => [{ kind: "acceptance_cases", content: { ...cases,
        cases: [{ id: "AC-1", statement: "The command prints JSON.", requestQuotes: [quote] }] } }]);
      await expect(f.stages.intent(f.context("intent"))).rejects.toMatchObject({ code: "CCC_PLANNING_REQUEST_QUOTE_UNRESOLVED" });
      expect(f.opens.some((o) => o.roleId === "acceptance-reviewer")).toBe(false);
    }
  });

  async function addCitation(f: Awaited<ReturnType<typeof seed>>, rawText = "The supported API prints hello.") {
    const raw = Buffer.from(rawText);
    const fields = { requestedUrl: "https://nodejs.org/docs/latest-v24.x/api/console.html", finalUrl: "https://nodejs.org/docs/latest-v24.x/api/console.html", rawSha256: sha(rawText), retrievedAt: NOW };
    const citation = { ...fields, citationId: sha(canonicalCccPrdJson(fields)).slice(0, 32), redirectChain: [], resolvedAddress: "1.1.1.1", status: 200, contentType: "text/plain", rawBytes: raw.byteLength, truncated: false, policySha256: cccPlanningSourcePolicySha256() };
    const grant = await f.ledger.reserveCccPlanningResearchFetch({ runId: f.run.runId, nodeId: "research:researcher", nodeAttempt: 1, maxRawBytes: 1_048_576, fence: f.context("research").fence });
    const ref = await f.publish("citation", { schema: "ccc-planning.citation.v1", citation, rawBase64: raw.toString("base64") }, "research");
    await f.ledger.settleCccPlanningResearchFetch({ grantKey: grant.grantKey, rawBytes: raw.byteLength, outcome: "fetched" });
    return { citation, ref, rawText };
  }

  it("ST1 source verification checks exact fetched bytes and grant counters without a network fetch", async () => {
    const f = await seed(); await f.stages.intent(f.context("intent"));
    const { citation, ref, rawText } = await addCitation(f);
    f.setScript(async (open) => open.roleId === "researcher" ? [{ kind: "research_evidence", content: `Public fact [${citation.citationId}]: ${rawText}` }]
      : open.roleId === "source-verifier" ? [{ kind: "source_verification", content: { schema: "ccc-planning.source-verification.v1", claims: [{ citationId: citation.citationId, quote: "API prints hello", status: "supported" }], unchecked: [] } }] : cleanScript(open));
    expect((await f.stages.research(f.context("research"))).kind).toBe("committed");
    const open = f.opens.find((o) => o.roleId === "source-verifier")!;
    expect(open.inputs).toContainEqual(ref);
    const tools = createCccPlanningResearchTools({ open, ledger: f.ledger, artifacts: f.artifacts });
    expect(tools.map((t) => t.name)).toEqual(["ccc_research_fetch", "ccc_citation_read"]);
    const read = tools.find((t) => t.name === "ccc_citation_read")!;
    const result = await read.execute("fixture", { citationId: citation.citationId });
    expect(result.content).toEqual([{ type: "text", text: rawText }]);
    const status = await f.ledger.inspectCccPlanningRun(f.run.runId);
    expect(status.budgets.researchFetches.spent).toBe(1);
    expect(status.budgets.researchBytes.spent).toBe(Buffer.byteLength(rawText));
  });

  it("ST1 source verification refuses a fabricated quote before any design is admitted", async () => {
    const f = await seed(); await f.stages.intent(f.context("intent"));
    const { citation } = await addCitation(f);
    f.setScript(async (open) => open.roleId === "researcher" ? [{ kind: "research_evidence", content: `Public fact [${citation.citationId}]: prints hello.` }]
      : [{ kind: "source_verification", content: { schema: "ccc-planning.source-verification.v1", claims: [{ citationId: citation.citationId, quote: "A fabricated quote", status: "supported" }], unchecked: [] } }]);
    await expect(f.stages.research(f.context("research"))).rejects.toMatchObject({ code: "CCC_PLANNING_REQUEST_QUOTE_UNRESOLVED" });
    expect(f.opens.every((o) => o.stageId !== "design")).toBe(true);
  });

  it("ST1 failed preflight preserves native spend and audit evidence", async () => {
    const f = await seed();
    f.setScript(async () => []);
    const stages = createCccPlanningFrontStages({ promptFor: async () => "probe", runPreflight: async (ctx) => {
      const session = await ctx.sessions.open({ run: ctx.run, stageId: "preflight", roleId: "preflight-critic", lineageId: "preflight:critic", nodeAttemptOrdinal: 1, phase: "planning", fence: ctx.fence, inputs: [], readSnapshot: { kind: "admitted-base" }, preflight: true, signal: ctx.signal });
      try { await session.run("probe"); } finally { await session.dispose(); }
      const status = await ctx.ledger.inspectCccPlanningRun(ctx.run.runId);
      await f.publish("tool_fidelity_receipt", { schema: "ccc-tool-fidelity.v1", passed: false, preflightSpent: status.budgets.planning.preflightSpent }, "preflight");
      return { kind: "blocked", state: "blocked_provider", code: "CCC_PROVIDER_PIN_DRIFT" };
    } });
    expect(await stages.preflight(f.context("preflight"))).toMatchObject({ kind: "blocked", state: "blocked_provider" });
    const status = await f.ledger.inspectCccPlanningRun(f.run.runId);
    expect(status.budgets.planning).toMatchObject({ spent: 1, preflightSpent: 1 });
    const rows = await h.adminDb().execute(sql`SELECT mutation_type, metadata FROM project.run_audit_events WHERE run_id=${f.run.runId} AND mutation_type IN ('ccc-planning:call:reserved','ccc-planning:call:terminal')`);
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.metadata)).toEqual(expect.arrayContaining([expect.objectContaining({ preflight: true, roleId: "preflight-critic" })]));
    expect(await stages.preflight(f.context("preflight"))).toMatchObject({ kind: "blocked", state: "blocked_provider" });
    expect(f.opens).toHaveLength(1);
  });

  it("ST1 completed research evidence cannot replay with a different acceptance packet", async () => {
    const f = await seed(); await f.stages.intent(f.context("intent"));
    await f.publish("research_evidence", "Repository facts: unknown.", "research", "researcher", []);
    await expect(f.stages.research(f.context("research"))).rejects.toMatchObject({ code: "CCC_PLANNING_REVIEWED_BYTES_DRIFT" });
    expect(f.opens.map((o) => o.roleId)).not.toContain("source-verifier");
  });

  it("ST1 public citation bytes must match their own recorded digest", async () => {
    const f = await seed(); await f.stages.intent(f.context("intent"));
    const { citation } = await addCitation(f);
    await f.publish("citation", { schema: "ccc-planning.citation.v1", citation: { ...citation, citationId: "f".repeat(32) }, rawBase64: Buffer.from("tampered").toString("base64") }, "research");
    f.setScript(async (open) => open.roleId === "researcher" ? [{ kind: "research_evidence", content: `Public fact [${citation.citationId}]: prints hello.` }] : cleanScript(open));
    await expect(f.stages.research(f.context("research"))).rejects.toMatchObject({ code: "CCC_PLANNING_ARTIFACT_DIGEST_MISMATCH" });
  });

  it("ST1 a failed parallel designer waits for its sibling session to dispose before returning", async () => {
    const f = await seed(); await toDesign(f);
    let enteredB!: () => void; let releaseB!: () => void; let disposedA!: () => void;
    const bEntered = new Promise<void>((resolve) => { enteredB = resolve; });
    const bRelease = new Promise<void>((resolve) => { releaseB = resolve; });
    const aDisposed = new Promise<void>((resolve) => { disposedA = resolve; });
    f.onDispose((open) => { if (open.roleId === "designer-a") disposedA(); });
    f.setScript(async (open) => {
      if (open.roleId === "designer-a") { await bEntered; throw new Error("local fixture design failure"); }
      enteredB(); await bRelease; return cleanScript(open);
    });
    let settled = false;
    const result = f.stages.design(f.context("design")).then(() => { settled = true; return null; }, (error: unknown) => { settled = true; return error; });
    await aDisposed;
    await new Promise<void>((resolve) => setImmediate(resolve));
    const returnedBeforeSiblingClosed = settled;
    releaseB();
    expect(await result).toBeInstanceOf(Error);
    expect(returnedBeforeSiblingClosed).toBe(false);
    expect(f.disposed()).toBe(6);
  });

  it("ST1 native research tools publish exact citations and refuse the ninth fetch before I/O", async () => {
    const f = await seed();
    const ctx = f.context("research");
    const open: Open = { run: f.run, stageId: "research", roleId: "researcher", lineageId: "research:researcher", nodeAttemptOrdinal: 1, phase: "planning", fence: ctx.fence, inputs: [f.requestRef], readSnapshot: { kind: "admitted-base" }, signal: ctx.signal };
    const lookup = vi.spyOn(dns.promises, "lookup").mockResolvedValue([{ address: "1.1.1.1", family: 4 }] as never);
    sourceIo.active = true; sourceIo.requests = 0;
    try {
      const [fetch, read] = createCccPlanningResearchTools({ open, ledger: f.ledger, artifacts: f.artifacts });
      for (let n = 1; n <= 8; n++) await fetch!.execute(`fetch${n}`, { url: `https://nodejs.org/docs/latest-v24.x/api/console.html?n=${n}` }, ctx.signal);
      await expect(fetch!.execute("fetch9", { url: "https://nodejs.org/docs/latest-v24.x/api/console.html?n=9" }, ctx.signal)).rejects.toMatchObject({ reason: "grant-exhausted" });
      expect(sourceIo.requests).toBe(8);
      const citations = (await f.artifacts.listCccPlanningArtifacts(f.run.planningTaskId)).filter((a) => a.envelope.kind === "citation");
      expect(citations).toHaveLength(8);
      const stored = await f.artifacts.readCccPlanningArtifact(f.run.planningTaskId, citations[0]!.key);
      const citation = JSON.parse(stored!.text).citation;
      expect((await read!.execute("read", { citationId: citation.citationId })).content).toEqual([{ type: "text", text: sourceIo.body }]);
      expect((await f.ledger.inspectCccPlanningRun(f.run.runId)).budgets.researchFetches.spent).toBe(8);
    } finally { lookup.mockRestore(); sourceIo.active = false; }
  });

  it("ST1 incomplete acceptance and design critic artifacts never count as completed stages", async () => {
    const f = await seed();
    const candidate = await f.publish("acceptance_cases", cases, "intent", "intent-assessor", [f.requestRef]);
    await f.publish("acceptance_review", { verdict: "accept", findings: [] }, "intent", "acceptance-reviewer", [f.requestRef, candidate], "blocked");
    await expect(f.stages.intent(f.context("intent"))).rejects.toMatchObject({ code: "CCC_PLANNING_ARTIFACT_INPUT_UNPUBLISHED" });
    const d = await seed(); await toDesign(d); await d.stages.design(d.context("design"));
    const records = await d.artifacts.listCccPlanningArtifacts(d.run.planningTaskId);
    const inputs = records.filter((r) => ["original_request", "acceptance_cases", "research_evidence"].includes(r.envelope.kind)
      || r.envelope.kind === "design_alternative" && r.envelope.producer.roleId === "designer-a").map((r) => ({ artifactKey: r.key, digest: r.envelope.outputDigest }));
    await d.publish("design_review", { verdict: "accept", findings: [] }, "design-review", "design-a-reviewer", inputs, "blocked");
    await expect(d.stages["design-review"](d.context("design-review"))).rejects.toMatchObject({ code: "CCC_PLANNING_ARTIFACT_INPUT_UNPUBLISHED" });
  });

  it("ST1 objection identity distinguishes new candidate keys even when their output bytes match", async () => {
    const f = await seed(); await toDesign(f); await f.stages.design(f.context("design"));
    const record = (await f.artifacts.listCccPlanningArtifacts(f.run.planningTaskId)).find((r) => r.envelope.kind === "design_alternative" && r.envelope.producer.roleId === "designer-a")!;
    const first = await readCccPlanningStageArtifact(f.context("design-review"), { artifactKey: record.key, digest: record.envelope.outputDigest });
    const secondRef = await f.publish("design_alternative", first.text, "design", "designer-a", first.record.envelope.inputs);
    const second = await readCccPlanningStageArtifact(f.context("design-review"), secondRef);
    expect(second.record.envelope.outputDigest).toBe(first.record.envelope.outputDigest);
    const verdict: CccReviewVerdict = { verdict: "reject", findings: [{ severity: "blocking", ref: { kind: "counterexample", text: "No output" }, summary: "Missing behavior." }] };
    const a = await publishCccPlanningVerdictObjections(f.context("design-review"), verdict, "design-a-reviewer", first, [cccPlanningArtifactRef(first)]);
    const b = await publishCccPlanningVerdictObjections(f.context("design-review"), verdict, "design-a-reviewer", second, [secondRef]);
    expect(a[0]!.artifactKey).not.toBe(b[0]!.artifactKey);
  });
});
