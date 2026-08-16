import { createHash } from "node:crypto";
import { canonicalCccPrdJson, compareCccPrdCodeUnits } from "../ccc-prd/contract.js";
import {
  CCC_CAMPAIGN_EXECUTION_BUNDLE_MEMBER_SCHEMA_VERSION,
  CCC_CAMPAIGN_EXECUTION_BUNDLE_MEMBER_SET_SCHEMA_VERSION,
  CCC_CAMPAIGN_EXECUTION_BUNDLE_SCHEMA_VERSION,
} from "./types.js";
import type {
  CccCampaignExecutionBundle,
  CccCampaignExecutionBundleInput,
  CccCampaignExecutionBundleMember,
  CccCampaignExecutionBundleMemberInput,
} from "./types.js";

export {
  CCC_CAMPAIGN_EXECUTION_BUNDLE_MEMBER_SCHEMA_VERSION,
  CCC_CAMPAIGN_EXECUTION_BUNDLE_MEMBER_SET_SCHEMA_VERSION,
  CCC_CAMPAIGN_EXECUTION_BUNDLE_SCHEMA_VERSION,
};

const LOWERCASE_SHA256 = /^[a-f0-9]{64}$/u;
const GIT_OBJECT_ID = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u;
const BUNDLE_KEYS = [
  "schemaVersion",
  "bundleId",
  "confirmationDigest",
  "memberSetHash",
  "projectId",
  "importId",
  "campaignId",
  "idempotencyKey",
  "workflowId",
  "workItemId",
  "workflowIrHash",
  "packetHash",
  "sidecarHash",
  "bundleHash",
  "manifestHash",
  "executionPolicySha256",
  "targetRepository",
  "targetBase",
  "bundleExpiresAt",
  "members",
] as const;
const MEMBER_KEYS = [
  "ordinal",
  "nativeTaskId",
  "semanticTaskId",
  "actionId",
  "actionTarget",
  "providerId",
  "modelId",
  "transport",
  "routeSha256",
  "bindingHash",
  "taskDeadlineAt",
  "memberDigest",
] as const;
const TRANSPORTS = new Set(["pi", "cli", "workflow"] as const);

export class CccCampaignExecutionBundleError extends Error {
  public readonly code = "CCC_CAMPAIGN_EXECUTION_BUNDLE_REFUSED";

  public constructor(message: string) {
    super(message);
    this.name = "CccCampaignExecutionBundleError";
  }
}

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function canonicalText(value: string, label: string): string {
  if (typeof value !== "string" || value.length === 0 || value !== value.trim()) {
    throw new CccCampaignExecutionBundleError(
      `CCC execution bundle ${label} must be a non-empty canonical string`,
    );
  }
  return value;
}

function canonicalSha256(value: string, label: string): string {
  if (!LOWERCASE_SHA256.test(value)) {
    throw new CccCampaignExecutionBundleError(
      `CCC execution bundle ${label} must be a lowercase SHA-256 digest`,
    );
  }
  return value;
}

function canonicalTimestamp(value: string, label: string): string {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== value) {
    throw new CccCampaignExecutionBundleError(
      `CCC execution bundle ${label} must be a canonical ISO timestamp`,
    );
  }
  return value;
}

function duplicate(values: readonly string[]): boolean {
  return new Set(values).size !== values.length;
}

function exactKeys(
  value: Record<string, unknown>,
  expected: readonly string[],
  label: string,
): void {
  const observed = Object.keys(value).sort(compareCccPrdCodeUnits);
  const canonicalExpected = [...expected].sort(compareCccPrdCodeUnits);
  if (canonicalCccPrdJson(observed) !== canonicalCccPrdJson(canonicalExpected)) {
    throw new CccCampaignExecutionBundleError(
      `${label} fields must be exactly ${canonicalExpected.join(", ")}; received ${observed.join(", ") || "none"}`,
    );
  }
}

/**
 * Canonicalize one member and seal it under its own member digest. The member
 * digest covers the member's identity, its execution route digest, and its
 * authority binding hash, so any divergence in what the confirmation digest
 * covers diverges here first.
 */
function canonicalMember(
  input: CccCampaignExecutionBundleMemberInput,
): CccCampaignExecutionBundleMember {
  if (!Number.isSafeInteger(input.ordinal) || input.ordinal < 0) {
    throw new CccCampaignExecutionBundleError(
      "CCC execution bundle member ordinal must be a non-negative safe integer",
    );
  }
  if (typeof input.transport !== "string" || !TRANSPORTS.has(input.transport)) {
    throw new CccCampaignExecutionBundleError(
      "CCC execution bundle member transport is invalid",
    );
  }
  const canonical = {
    ordinal: input.ordinal,
    nativeTaskId: canonicalText(input.nativeTaskId, "member native task ID"),
    semanticTaskId: canonicalText(input.semanticTaskId, "member semantic task ID"),
    actionId: canonicalText(input.actionId, "member action ID"),
    actionTarget: canonicalText(input.actionTarget, "member action target"),
    providerId: canonicalText(input.providerId, "member provider ID"),
    modelId: canonicalText(input.modelId, "member model ID"),
    transport: input.transport,
    routeSha256: canonicalSha256(input.routeSha256, "member route digest"),
    bindingHash: canonicalSha256(input.bindingHash, "member binding hash"),
    taskDeadlineAt: canonicalTimestamp(input.taskDeadlineAt, "member deadline"),
  } as const;
  const memberDigest = sha256(canonicalCccPrdJson({
    schema: CCC_CAMPAIGN_EXECUTION_BUNDLE_MEMBER_SCHEMA_VERSION,
    ...canonical,
  }));
  return { ...canonical, memberDigest };
}

/**
 * Bind one operator confirmation digest over the COMPLETE member set: import,
 * workflow, execution policy, and every member's routes (via each member
 * digest). Members are sealed in ascending ordinal order so caller ordering
 * cannot change the digest. The bundle expiry is derived, never asserted: it
 * is the LATEST member deadline. Schema layer only; claiming is T2.
 */
export function createCccCampaignExecutionBundle(
  input: CccCampaignExecutionBundleInput,
): CccCampaignExecutionBundle {
  const members = input.members
    .map(canonicalMember)
    .sort((left, right) => left.ordinal - right.ordinal);
  if (members.length === 0) {
    throw new CccCampaignExecutionBundleError(
      "CCC execution bundle requires at least one sealed member",
    );
  }
  if (members.some((member, index) => member.ordinal !== index)) {
    throw new CccCampaignExecutionBundleError(
      "CCC execution bundle member ordinals must be unique and contiguous from zero",
    );
  }
  if (
    duplicate(members.map(({ nativeTaskId }) => nativeTaskId))
    || duplicate(members.map(({ semanticTaskId }) => semanticTaskId))
    || duplicate(members.map(({ bindingHash }) => bindingHash))
    || duplicate(members.map(({ nativeTaskId, actionId }) => `${nativeTaskId}\0${actionId}`))
  ) {
    throw new CccCampaignExecutionBundleError(
      "CCC execution bundle member set is incomplete or ambiguous",
    );
  }
  const targetBase = canonicalText(input.targetBase, "target base");
  if (!GIT_OBJECT_ID.test(targetBase)) {
    throw new CccCampaignExecutionBundleError(
      "CCC execution bundle target base must be a Git object ID",
    );
  }
  const memberSetHash = sha256(canonicalCccPrdJson({
    schema: CCC_CAMPAIGN_EXECUTION_BUNDLE_MEMBER_SET_SCHEMA_VERSION,
    members: members.map(({ ordinal, memberDigest }) => ({ ordinal, memberDigest })),
  }));
  const confirmationDigest = sha256(canonicalCccPrdJson({
    schema: CCC_CAMPAIGN_EXECUTION_BUNDLE_SCHEMA_VERSION,
    projectId: canonicalText(input.projectId, "project ID"),
    importId: canonicalText(input.importId, "import ID"),
    campaignId: canonicalText(input.campaignId, "campaign ID"),
    idempotencyKey: canonicalText(input.idempotencyKey, "idempotency key"),
    workflowId: canonicalText(input.workflowId, "workflow ID"),
    workItemId: canonicalText(input.workItemId, "work-item ID"),
    workflowIrHash: canonicalSha256(input.workflowIrHash, "workflow IR hash"),
    packetHash: canonicalSha256(input.packetHash, "packet hash"),
    sidecarHash: canonicalSha256(input.sidecarHash, "sidecar hash"),
    bundleHash: canonicalSha256(input.bundleHash, "bundle hash"),
    manifestHash: canonicalSha256(input.manifestHash, "manifest hash"),
    executionPolicySha256: canonicalSha256(
      input.executionPolicySha256,
      "execution-policy hash",
    ),
    targetRepository: canonicalText(input.targetRepository, "target repository"),
    targetBase,
    memberSetHash,
  }));
  const bundleExpiresAt = members.reduce((latest, member) =>
    Date.parse(member.taskDeadlineAt) > Date.parse(latest)
      ? member.taskDeadlineAt
      : latest, members[0]!.taskDeadlineAt);
  return {
    schemaVersion: CCC_CAMPAIGN_EXECUTION_BUNDLE_SCHEMA_VERSION,
    bundleId: `ccc-execution-bundle-${confirmationDigest}`,
    confirmationDigest,
    memberSetHash,
    projectId: input.projectId,
    importId: input.importId,
    campaignId: input.campaignId,
    idempotencyKey: input.idempotencyKey,
    workflowId: input.workflowId,
    workItemId: input.workItemId,
    workflowIrHash: input.workflowIrHash,
    packetHash: input.packetHash,
    sidecarHash: input.sidecarHash,
    bundleHash: input.bundleHash,
    manifestHash: input.manifestHash,
    executionPolicySha256: input.executionPolicySha256,
    targetRepository: input.targetRepository,
    targetBase,
    bundleExpiresAt,
    members,
  };
}

/**
 * Parse and validate a serialized execution bundle. Refuses, never ignores:
 * unknown bundle or member keys, ordinals that are not the complete
 * contiguous zero-based set, member digests that do not cover the member
 * bytes actually present, a confirmation digest computed over anything other
 * than the complete member set, and an expiry that is not exactly the latest
 * member deadline.
 */
export function parseCccCampaignExecutionBundle(
  value: unknown,
): CccCampaignExecutionBundle {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new CccCampaignExecutionBundleError(
      "CCC execution bundle must be an object",
    );
  }
  const bundle = value as Record<string, unknown>;
  exactKeys(bundle, BUNDLE_KEYS, "CCC execution bundle");
  if (bundle.schemaVersion !== CCC_CAMPAIGN_EXECUTION_BUNDLE_SCHEMA_VERSION) {
    throw new CccCampaignExecutionBundleError(
      `CCC execution bundle requires ${CCC_CAMPAIGN_EXECUTION_BUNDLE_SCHEMA_VERSION}`,
    );
  }
  if (!Array.isArray(bundle.members) || bundle.members.length === 0) {
    throw new CccCampaignExecutionBundleError(
      "CCC execution bundle requires at least one sealed member",
    );
  }
  const members = bundle.members.map((candidate, index) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
      throw new CccCampaignExecutionBundleError(
        `CCC execution bundle member ${index} must be an object`,
      );
    }
    const member = candidate as Record<string, unknown>;
    exactKeys(member, MEMBER_KEYS, `CCC execution bundle member ${index}`);
    return canonicalMember({
      ordinal: member.ordinal as number,
      nativeTaskId: member.nativeTaskId as string,
      semanticTaskId: member.semanticTaskId as string,
      actionId: member.actionId as string,
      actionTarget: member.actionTarget as string,
      providerId: member.providerId as string,
      modelId: member.modelId as string,
      transport: member.transport as CccCampaignExecutionBundleMemberInput["transport"],
      routeSha256: member.routeSha256 as string,
      bindingHash: member.bindingHash as string,
      taskDeadlineAt: member.taskDeadlineAt as string,
    });
  }).sort((left, right) => left.ordinal - right.ordinal);
  if (members.some((member, index) => member.ordinal !== index)) {
    throw new CccCampaignExecutionBundleError(
      "CCC execution bundle member ordinals must be unique and contiguous from zero",
  );
  }
  const sealed = canonicalMemberDigestsMatch(bundle, members);
  if (!sealed) {
    throw new CccCampaignExecutionBundleError(
      "CCC execution bundle member digest does not cover the member bytes present",
    );
  }
  const derived = createCccCampaignExecutionBundle({
    projectId: requireBundleText(bundle.projectId, "project ID"),
    importId: requireBundleText(bundle.importId, "import ID"),
    campaignId: requireBundleText(bundle.campaignId, "campaign ID"),
    idempotencyKey: requireBundleText(bundle.idempotencyKey, "idempotency key"),
    workflowId: requireBundleText(bundle.workflowId, "workflow ID"),
    workItemId: requireBundleText(bundle.workItemId, "work-item ID"),
    workflowIrHash: requireBundleSha256(bundle.workflowIrHash, "workflow IR hash"),
    packetHash: requireBundleSha256(bundle.packetHash, "packet hash"),
    sidecarHash: requireBundleSha256(bundle.sidecarHash, "sidecar hash"),
    bundleHash: requireBundleSha256(bundle.bundleHash, "bundle hash"),
    manifestHash: requireBundleSha256(bundle.manifestHash, "manifest hash"),
    executionPolicySha256: requireBundleSha256(
      bundle.executionPolicySha256,
      "execution-policy hash",
    ),
    targetRepository: requireBundleText(bundle.targetRepository, "target repository"),
    targetBase: requireBundleText(bundle.targetBase, "target base"),
    members,
  });
  if (bundle.confirmationDigest !== derived.confirmationDigest) {
    throw new CccCampaignExecutionBundleError(
      "CCC execution bundle confirmation digest does not cover the complete member set",
    );
  }
  if (bundle.memberSetHash !== derived.memberSetHash) {
    throw new CccCampaignExecutionBundleError(
      "CCC execution bundle member set hash does not cover the complete member set",
    );
  }
  if (bundle.bundleId !== derived.bundleId) {
    throw new CccCampaignExecutionBundleError(
      "CCC execution bundle ID must be derived from the confirmation digest",
    );
  }
  if (canonicalTimestamp(bundle.bundleExpiresAt as string, "bundle expiry")
    !== derived.bundleExpiresAt) {
    throw new CccCampaignExecutionBundleError(
      `CCC execution bundle expiry must be the latest member deadline ${derived.bundleExpiresAt}`,
    );
  }
  return derived;
}

function requireBundleText(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0 || value !== value.trim()) {
    throw new CccCampaignExecutionBundleError(
      `CCC execution bundle ${label} must be a non-empty canonical string`,
    );
  }
  return value;
}

function requireBundleSha256(value: unknown, label: string): string {
  const hash = requireBundleText(value, label);
  if (!LOWERCASE_SHA256.test(hash)) {
    throw new CccCampaignExecutionBundleError(
      `CCC execution bundle ${label} must be a lowercase SHA-256 digest`,
    );
  }
  return hash;
}

/**
 * Every member's stated memberDigest must cover the member bytes actually
 * present; a stale or transplanted digest is a member-digest mismatch.
 */
function canonicalMemberDigestsMatch(
  bundle: Record<string, unknown>,
  members: readonly CccCampaignExecutionBundleMember[],
): boolean {
  const stated = bundle.members as ReadonlyArray<Record<string, unknown>>;
  return members.every((member, index) =>
    member.ordinal === stated[index]!.ordinal
    && member.memberDigest === stated[index]!.memberDigest);
}
