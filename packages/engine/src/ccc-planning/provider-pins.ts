import { createHash } from "node:crypto";
import { canonicalCccPrdJson, type CustomProvider } from "@fusion/core";
import { validateCccLoopbackHttpUrl } from "../ccc-loopback-policy.js";

/** FNXC:CccProviderPins 2026-10-16-09:06: Only exact, keyless, unsynchronized loopback entries may serve admitted planning. */
export type CccProviderPinDriftReason = "missing" | "not-loopback" | "api-key-present" | "model-count"
  | "model-id" | "provenance-present" | "sync-enabled" | "digest";
export class CccProviderPinDriftError extends Error {
  readonly code = "CCC_PROVIDER_PIN_DRIFT" as const;
  constructor(readonly reason: CccProviderPinDriftReason) { super(`CCC_PROVIDER_PIN_DRIFT: ${reason}`); }
}
const EXACT_MODELS = new Set(["glm/glm-5.3", "glm/glm-5.3-flash", "minimax/MiniMax-M3"]);
export function cccProviderPinEntrySha256(provider: CustomProvider): string {
  return createHash("sha256").update(canonicalCccPrdJson(provider)).digest("hex");
}
export function assertCccProviderPinned(input: Readonly<{
  providers: readonly CustomProvider[]; providerId: string; modelId: string; settingsEntrySha256: string;
}>): void {
  const fail = (reason: CccProviderPinDriftReason): never => { throw new CccProviderPinDriftError(reason); };
  const matches = input.providers.filter((p) => p.id === input.providerId);
  if (matches.length !== 1) fail("missing");
  const provider = matches[0]!;
  if (provider.apiType !== "openai-compatible" || !validateCccLoopbackHttpUrl(provider.baseUrl).ok) fail("not-loopback");
  if (Object.hasOwn(provider, "apiKey")) fail("api-key-present");
  if (!Array.isArray(provider.models) || provider.models.length !== 1) fail("model-count");
  if (!EXACT_MODELS.has(input.modelId) || provider.models![0]!.id !== input.modelId) fail("model-id");
  if (Object.hasOwn(provider, "modelProvenance")) fail("provenance-present");
  if (provider.modelSync !== "disabled") fail("sync-enabled");
  let digest: string;
  try { digest = cccProviderPinEntrySha256(provider); } catch { fail("digest"); }
  if (!/^[a-f0-9]{64}$/u.test(input.settingsEntrySha256) || digest! !== input.settingsEntrySha256) fail("digest");
}
