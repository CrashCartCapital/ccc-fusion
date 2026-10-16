import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import type { CccStreamGuard } from "../agent-runtime.js";

/** FNXC:CccModelGuard 2026-10-16-09:06: Bound reasoning-only and repetitive model output without retaining its content. */
export type CccDegenerateOutputLimits = Readonly<{
  placeholderMax: number; zeroWidthRatioMax: number; deflateRatioMin: number; textOnlyStreakMax: number;
}>;
export const CCC_DEGENERATE_OUTPUT_LIMITS: CccDegenerateOutputLimits = Object.freeze({
  placeholderMax: 3, zeroWidthRatioMax: 0.5, deflateRatioMin: 0.05, textOnlyStreakMax: 2,
});
export type CccDegenerateOutputReason = "placeholder-runaway" | "zero-width-padding" | "repetition"
  | "empty-visible-output" | "tool-shaped-text" | "text-only-streak";
type Metrics = Readonly<{ visibleChars: number; reasoningChars: number; placeholderCount: number;
  zeroWidthRatio: number; deflateRatio: number; textOnlyStreak: number }>;
export type CccDegenerateOutputVerdict = Readonly<{ degenerate: false }>
  | Readonly<{ degenerate: true; reason: CccDegenerateOutputReason; metrics: Metrics }>;
const CLEAN = Object.freeze({ degenerate: false as const });
const ZERO_WIDTH = /[\u200b-\u200f\u2060\ufeff]/gu;
const PLACEHOLDER_TAIL = "unavailable)";
function validate(limits: CccDegenerateOutputLimits): void {
  if (!Number.isInteger(limits.placeholderMax) || limits.placeholderMax < 1
    || !Number.isInteger(limits.textOnlyStreakMax) || limits.textOnlyStreakMax < 1
    || !Number.isFinite(limits.zeroWidthRatioMax) || limits.zeroWidthRatioMax <= 0 || limits.zeroWidthRatioMax > 1
    || !Number.isFinite(limits.deflateRatioMin) || limits.deflateRatioMin <= 0 || limits.deflateRatioMin > 1) {
    throw new TypeError("Invalid CCC degenerate output limits");
  }
}
function zeroWidth(c: string): boolean { return /[\u200b-\u200f\u2060\ufeff]/u.test(c); }

export class CccDegenerateOutputObserver {
  private readonly limits: CccDegenerateOutputLimits;
  private tails = { text: "", thinking: "" };
  private windows: Record<"text" | "thinking", string[]> = { text: [], thinking: [] };
  private zeroCounts = { text: 0, thinking: 0 };
  private totals = { text: 0, thinking: 0 };
  private placeholders = 0;
  private verdict: CccDegenerateOutputVerdict = CLEAN;
  constructor(limits: CccDegenerateOutputLimits = CCC_DEGENERATE_OUTPUT_LIMITS) {
    validate(limits);
    this.limits = Object.freeze({ ...limits });
  }
  observeDelta(kind: "text" | "thinking", chunk: string): CccDegenerateOutputVerdict {
    if (this.verdict.degenerate) return this.verdict;
    const searchable = this.tails[kind] + chunk;
    this.placeholders += searchable.split(PLACEHOLDER_TAIL).length - 1;
    this.tails[kind] = searchable.slice(-(PLACEHOLDER_TAIL.length - 1));
    const fail = (reason: CccDegenerateOutputReason, ratio = 0, compression = 1) => {
      this.verdict = Object.freeze({ degenerate: true, reason, metrics: Object.freeze({
        visibleChars: this.totals.text, reasoningChars: this.totals.thinking, placeholderCount: this.placeholders,
        zeroWidthRatio: ratio, deflateRatio: compression, textOnlyStreak: 0,
      }) });
      return this.verdict;
    };
    if (this.placeholders >= this.limits.placeholderMax) return fail("placeholder-runaway");
    for (const c of chunk) {
      const prior = this.windows[kind];
      this.totals[kind]++;
      if (zeroWidth(c)) this.zeroCounts[kind]++;
      const priorTotal = this.totals[kind] - 1;
      if (priorTotal >= 4096 && zeroWidth(prior[(priorTotal - 4096) % 16384]!)) this.zeroCounts[kind]--;
      prior[priorTotal % 16384] = c;
      if (this.totals[kind] >= 4096) {
        const ratio = this.zeroCounts[kind] / 4096;
        if (ratio > this.limits.zeroWidthRatioMax) return fail("zero-width-padding", ratio);
      }
      // FNXC:CccModelGuard 2026-10-16-09:30: Count and evict code points consistently, including astral text.
      // Compression checks use overlapping 16,384-code-point windows every 1,024 code points; memory stays bounded per channel.
      if (this.windows[kind].length === 16384 && this.totals[kind] % 1024 === 0) {
        const start = this.totals[kind] % 16384;
        const bytes = Buffer.from([...prior.slice(start), ...prior.slice(0, start)].join(""));
        const ratio = deflateSync(bytes).byteLength / bytes.byteLength;
        if (ratio < this.limits.deflateRatioMin) return fail("repetition", 0, ratio);
      }
    }
    return CLEAN;
  }
}

export function detectCccDegenerateMessage(input: Readonly<{
  message: Readonly<{ text: string; reasoning: string; toolCallCount: number }>;
  priorTextOnlyStreak: number; requiresToolCall: boolean; limits: CccDegenerateOutputLimits;
}>): CccDegenerateOutputVerdict {
  validate(input.limits);
  const { message } = input;
  const observer = new CccDegenerateOutputObserver(input.limits);
  for (const [kind, text] of [["text", message.text], ["thinking", message.reasoning]] as const) {
    const verdict = observer.observeDelta(kind, text);
    if (verdict.degenerate) return verdict;
  }
  const visible = message.text.replace(ZERO_WIDTH, "").trim();
  const streak = message.toolCallCount === 0 ? input.priorTextOnlyStreak + 1 : 0;
  let reason: CccDegenerateOutputReason | undefined;
  if (message.toolCallCount === 0 && visible.length === 0) reason = "empty-visible-output";
  else if (message.toolCallCount === 0 && (/<tool_call\b/u.test(visible)
    || /"name"\s*:\s*"[^"\n]+"[\s\S]*"arguments"\s*:\s*\{/u.test(visible))) reason = "tool-shaped-text";
  else if (input.requiresToolCall && streak >= input.limits.textOnlyStreakMax) reason = "text-only-streak";
  return reason ? Object.freeze({ degenerate: true, reason, metrics: Object.freeze({
    visibleChars: visible.length, reasoningChars: message.reasoning.length, placeholderCount: 0,
    zeroWidthRatio: 0, deflateRatio: 1, textOnlyStreak: streak,
  }) }) : CLEAN;
}

export class CccDegenerateOutputError extends Error {
  readonly code = "CCC_MODEL_DEGENERATE_OUTPUT" as const;
  constructor(readonly reason: CccDegenerateOutputReason) { super(`CCC_MODEL_DEGENERATE_OUTPUT: ${reason}`); }
}

export function createCccStreamGuard(limits: CccDegenerateOutputLimits = CCC_DEGENERATE_OUTPUT_LIMITS): CccStreamGuard {
  let observer = new CccDegenerateOutputObserver(limits);
  let streak = 0;
  const convert = (verdict: CccDegenerateOutputVerdict) => verdict.degenerate
    ? Object.freeze({ degenerate: true as const, reason: verdict.reason,
      metricsDigest: createHash("sha256").update(JSON.stringify(verdict.metrics)).digest("hex") }) : CLEAN;
  return Object.freeze({
    observeDelta: (kind, chunk) => convert(observer.observeDelta(kind, chunk)),
    observeMessage: (message) => {
      const verdict = detectCccDegenerateMessage({ message, priorTextOnlyStreak: streak, requiresToolCall: true, limits });
      streak = message.toolCallCount === 0 ? streak + 1 : 0;
      observer = new CccDegenerateOutputObserver(limits);
      return convert(verdict);
    },
  });
}
