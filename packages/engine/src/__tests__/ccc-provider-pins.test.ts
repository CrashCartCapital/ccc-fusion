import { describe, expect, it } from "vitest";
import type { CustomProvider } from "@fusion/core";
import { assertCccProviderPinned, cccProviderPinEntrySha256 } from "../ccc-planning/provider-pins.js";

const provider = (): CustomProvider => ({ id: "pinned-flash", name: "Pinned Flash", apiType: "openai-compatible", baseUrl: "http://127.0.0.1:18123/v1", headers: { "X-OmniRoute-No-Cache": "true" }, modelSync: "disabled", models: [{ id: "glm/glm-5.3-flash", name: "Flash", reasoning: true, maxTokens: 32000, contextWindow: 200000 }] });
const check = (p: CustomProvider[], digest = cccProviderPinEntrySha256(provider()), modelId = "glm/glm-5.3-flash") => assertCccProviderPinned({ providers: p, providerId: "pinned-flash", modelId, settingsEntrySha256: digest });
describe("C6 provider pins", () => {
  it("accepts the exact canonical pin independently of key order", () => {
    const p = provider();
    expect(() => check([p])).not.toThrow();
    expect(cccProviderPinEntrySha256({ ...p, models: p.models })).toBe(cccProviderPinEntrySha256(p));
  });
  it.each([
    ["missing", () => []],
    ["not-loopback", () => [{ ...provider(), baseUrl: "https://example.com/v1" }]],
    ["api-key-present", () => [{ ...provider(), apiKey: "" }]],
    ["model-count", () => [{ ...provider(), models: [] }]],
    ["model-id", () => [{ ...provider(), models: [{ id: "combo", name: "combo" }] }]],
    ["provenance-present", () => [{ ...provider(), modelProvenance: {} }]],
    ["sync-enabled", () => [{ ...provider(), modelSync: undefined }]],
    ["digest", () => [{ ...provider(), name: "Changed" }]],
  ] as const)("refuses %s drift", (reason, providers) => {
    expect(() => check(providers() as CustomProvider[])).toThrow(expect.objectContaining({ code: "CCC_PROVIDER_PIN_DRIFT", reason }));
  });
  it("refuses duplicate provider identifiers", () => {
    expect(() => check([provider(), provider()])).toThrow(expect.objectContaining({ code: "CCC_PROVIDER_PIN_DRIFT", reason: "missing" }));
  });
  it("rejects a freshly digested floating model and unsupported transport", () => {
    const p = { ...provider(), models: [{ id: "glm/latest", name: "latest" }] };
    expect(() => check([p], cccProviderPinEntrySha256(p), "glm/latest")).toThrow(expect.objectContaining({ reason: "model-id" }));
    const wrong = { ...provider(), apiType: "anthropic-compatible" as const };
    expect(() => check([wrong], cccProviderPinEntrySha256(wrong))).toThrow(expect.objectContaining({ reason: "not-loopback" }));
  });
});
