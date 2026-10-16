import { and, eq, sql } from "drizzle-orm";
import { decodeCccCampaignProofAttemptRow } from "../ccc-campaign/proof-attempt.js";
import { validateCccPlanningNativeAcceptance, type CccPlanningNativeReviewAttempt,
  type CccPlanningProofCertificateV1 } from "../ccc-planning/native-acceptance.js";
import type { CccPlanningArtifactEnvelopeV1 } from "../ccc-planning/artifacts.js";
import type { CccPlanningProvenanceArtifact } from "../ccc-planning/artifact-provenance.js";
import type { CccPlanningRunCustody } from "../ccc-planning/types.js";
import type { DbTransaction } from "../postgres/data-layer.js";
import * as schema from "../postgres/schema/index.js";

export type CccPlanningNativeAcceptanceDocument = Readonly<{ key: string; content: string; metadata: CccPlanningArtifactEnvelopeV1 }>;

/** FNXC:CccPlanningAcceptance 2026-10-16-10:35: Fetch semantic evidence from the same PostgreSQL transaction as the anchor transition. No injected approval callback or caller-manufactured proof boolean can establish acceptance. */
export async function readCccPlanningNativeAcceptanceWithinTransaction(tx: DbTransaction, run: CccPlanningRunCustody,
  documents?: readonly CccPlanningNativeAcceptanceDocument[]): Promise<CccPlanningProofCertificateV1 | null> {
  if (!run.importId) return null;
  const anchors = await tx.execute(sql`SELECT revision, state, control_request FROM project.ccc_planning_runs
    WHERE project_id = ${run.projectId} AND run_id = ${run.runId} FOR UPDATE`) as unknown as Array<{
      revision: number; state: string; control_request: string | null }>;
  const anchor = anchors.length === 1 ? anchors[0]! : null;
  if (!anchor || anchor.revision !== run.revision || anchor.state !== run.state || anchor.control_request !== null) return null;
  const incomplete = await tx.execute(sql`SELECT 1 FROM project.workflow_work_items WHERE project_id = ${run.projectId}
    AND run_id = ${`ccc-prd:${run.importId}`} AND state <> 'succeeded' LIMIT 1`) as unknown as unknown[];
  if (incomplete.length) return null;
  const unsettled = await tx.execute(sql`SELECT 1 FROM project.run_audit_events d WHERE d.project_id = ${run.projectId}
    AND ((d.run_id = ${run.runId} AND d.mutation_type IN ('ccc-planning:call:reserved', 'ccc-planning:call:dispatched')
      AND NOT EXISTS (SELECT 1 FROM project.run_audit_events t WHERE t.project_id = d.project_id AND t.run_id = d.run_id
        AND t.mutation_type = 'ccc-planning:call:terminal' AND t.metadata->>'attemptKey' = d.metadata->>'attemptKey'))
      OR (d.campaign_import_id = ${run.importId} AND d.mutation_type IN ('ccc-campaign:provider-attempt:reserved', 'ccc-campaign:provider-attempt:dispatched')
      AND NOT EXISTS (SELECT 1 FROM project.run_audit_events t WHERE t.project_id = d.project_id AND t.campaign_import_id = d.campaign_import_id
        AND t.mutation_type = 'ccc-campaign:provider-attempt:terminal' AND t.metadata->>'attemptKey' = d.metadata->>'attemptKey'))) LIMIT 1`) as unknown as unknown[];
  if (unsettled.length) return null;
  const stored = documents ?? await tx.execute(sql`SELECT key, content, metadata FROM project.task_documents
    WHERE project_id = ${run.projectId} AND task_id = ${run.planningTaskId} AND key LIKE 'cccplan-%'`) as unknown as CccPlanningNativeAcceptanceDocument[];
  const artifacts = new Map<string, CccPlanningProvenanceArtifact>(stored.map((d) => [d.key, { record: { key: d.key, envelope: d.metadata }, text: d.content }]));
  const imports = await tx.execute(sql`SELECT campaign_manifest->>'campaignId' AS campaign_id FROM project.ccc_prd_imports
    WHERE project_id = ${run.projectId} AND import_id = ${run.importId}`) as unknown as Array<{ campaign_id: string }>;
  if (imports.length !== 1 || !imports[0]!.campaign_id) return null;
  const mappings = await tx.execute(sql`SELECT entity_id AS semantic_task_id, native_id AS native_task_id
    FROM project.ccc_prd_import_entities WHERE project_id = ${run.projectId} AND import_id = ${run.importId}
      AND entity_type = 'task'`) as unknown as Array<{ semantic_task_id: string; native_task_id: string }>;
  const reviews = await tx.execute(sql`SELECT metadata FROM project.run_audit_events
    WHERE project_id = ${run.projectId} AND run_id = ${run.runId} AND mutation_type = 'ccc-planning:call:terminal'`) as unknown as Array<{ metadata: CccPlanningNativeReviewAttempt }>;
  const table = schema.project.cccCampaignProofAttempts;
  const attempts = await tx.select().from(table).where(and(eq(table.projectId, run.projectId), eq(table.importId, run.importId)));
  return validateCccPlanningNativeAcceptance({ run, artifacts, campaignId: imports[0]!.campaign_id,
    taskMappings: mappings.map((m) => ({ semanticTaskId: m.semantic_task_id, nativeTaskId: m.native_task_id })),
    reviewAttempts: reviews.map((r) => r.metadata), proofAttempts: attempts.map(decodeCccCampaignProofAttemptRow) });
}
