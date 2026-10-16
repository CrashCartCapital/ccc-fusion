import { describe, expect, it } from "vitest";
import { CccDegenerateOutputObserver, createCccStreamGuard, detectCccDegenerateMessage } from "../ccc-confinement/degenerate-output.js";

const limits = { placeholderMax: 3, zeroWidthRatioMax: 0.5, deflateRatioMin: 0.05, textOnlyStreakMax: 2 };
describe("C6 degenerate output", () => {
  it("refuses M3 reasoning without visible output", () => {
    expect(detectCccDegenerateMessage({ message: { text: "\u200e ", reasoning: "I have finished the work", toolCallCount: 0 }, priorTextOnlyStreak: 0, requiresToolCall: true, limits })).toMatchObject({ degenerate: true, reason: "empty-visible-output" });
  });
  it("counts placeholders split across stream deltas without double counting the tail", () => {
    const guard = new CccDegenerateOutputObserver(limits);
    expect(guard.observeDelta("thinking", "(prior reasoning summary unavail")).toEqual({ degenerate: false });
    expect(guard.observeDelta("thinking", "able) unavailable) ")).toEqual({ degenerate: false });
    expect(guard.observeDelta("thinking", "unavailable)")).toMatchObject({ degenerate: true, reason: "placeholder-runaway" });
  });
  it("detects zero-width padding and repetitive text in bounded windows", () => {
    expect(new CccDegenerateOutputObserver(limits).observeDelta("text", "\u200e".repeat(4096))).toMatchObject({ reason: "zero-width-padding" });
    for (const visible of ["a", "😀"]) {
      const padding = "\u200e".repeat(2170) + visible.repeat(1926);
      expect([...padding]).toHaveLength(4096);
      expect(new CccDegenerateOutputObserver(limits).observeDelta("text", padding)).toMatchObject({
        reason: "zero-width-padding", metrics: { zeroWidthRatio: 2170 / 4096, visibleChars: 4096 },
      });
      const split = new CccDegenerateOutputObserver(limits);
      expect(split.observeDelta("thinking", padding.slice(0, 2170))).toEqual({ degenerate: false });
      expect(split.observeDelta("thinking", padding.slice(2170))).toMatchObject({ reason: "zero-width-padding" });
      expect(new CccDegenerateOutputObserver(limits).observeDelta("text", visible.repeat(16384))).toMatchObject({ reason: "repetition" });
    }
  });
  it("rejects unstructured tools and consecutive tool-free messages", () => {
    const guard = createCccStreamGuard(limits);
    expect(guard.observeMessage({ text: "Analysis complete", reasoning: "", toolCallCount: 0 })).toEqual({ degenerate: false });
    expect(guard.observeMessage({ text: "Ready now", reasoning: "", toolCallCount: 0 })).toMatchObject({ reason: "text-only-streak", metricsDigest: expect.stringMatching(/^[a-f0-9]{64}$/) });
    expect(createCccStreamGuard(limits).observeMessage({ text: '<tool_call>{"name":"edit","arguments":{}}</tool_call>', reasoning: "", toolCallCount: 0 })).toMatchObject({ reason: "tool-shaped-text" });
  });
  it("accepts structured tools with empty visible text and resets the streak", () => {
    const guard = createCccStreamGuard(limits);
    expect(guard.observeMessage({ text: "one", reasoning: "", toolCallCount: 0 })).toEqual({ degenerate: false });
    expect(guard.observeMessage({ text: "", reasoning: "working", toolCallCount: 1 })).toEqual({ degenerate: false });
    expect(guard.observeMessage({ text: "two", reasoning: "", toolCallCount: 0 })).toEqual({ degenerate: false });
  });
  it("inspects windows within a large chunk and refuses invalid limits", () => {
    const ordinary = Array.from({ length: 5000 }, (_, n) => ((n * 2654435761) >>> 0).toString(16)).join(" ");
    const chunk = ordinary + "\u200e".repeat(4096) + ordinary;
    expect(new CccDegenerateOutputObserver(limits).observeDelta("thinking", chunk)).toMatchObject({ reason: "zero-width-padding" });
    expect(() => createCccStreamGuard({ ...limits, placeholderMax: 0 })).toThrow();
  });
});
