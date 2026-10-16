import { CccPlanningRefusal, type CccPlanningArtifactRef } from "@fusion/core";
import { readCccPlanningStageArtifact, type CccPlanningStageArtifact } from "./stages/shared.js";
import type { CccPlanningStageContext } from "./ports.js";

export type CccPlanningOperatorAnswerSource = Readonly<{ ref: CccPlanningArtifactRef; text: string }>;
export type CccPlanningRequestSource = CccPlanningOperatorAnswerSource & Readonly<{ kind: "original_request" | "operator_answer" }>;

/** FNXC:CccPlanningIntent 2026-10-16-11:20: Call only with stage-port validated artifacts. Operator answer JSON is provenance; only its exact answer field is operator source text. Historical questions and controller labels are never quote sources. */
export function cccPlanningRequestSources(values: readonly CccPlanningStageArtifact[]): readonly CccPlanningRequestSource[] {
  return values.filter((v) => ["original_request", "operator_answer"].includes(v.record.envelope.kind))
    .sort((a, b) => a.record.envelope.runRevision - b.record.envelope.runRevision || a.record.key.localeCompare(b.record.key))
    .map((v) => {
      const kind = v.record.envelope.kind as CccPlanningRequestSource["kind"];
      let text = v.text;
      if (kind === "operator_answer") {
        let answer: { schema?: string; answer?: unknown };
        try { answer = JSON.parse(v.text) as typeof answer; }
        catch { throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_ENVELOPE_INVALID", "operator answer is not JSON"); }
        if (answer.schema !== "ccc-planning.operator-answer.v1" || typeof answer.answer !== "string" || answer.answer.length === 0)
          throw new CccPlanningRefusal("CCC_PLANNING_ARTIFACT_ENVELOPE_INVALID", "operator answer has no admitted answer text");
        text = answer.answer;
      }
      return { kind, ref: { artifactKey: v.record.key, digest: v.record.envelope.outputDigest }, text };
    });
}

/** Reconstruct compiler/review sources only from the acceptance assessor's explicit sealed inputs. Stage reads verify the original answer JSON and its historical question provenance. */
export async function readCccPlanningOperatorAnswers(ctx: Pick<CccPlanningStageContext, "run" | "artifacts">,
  acceptance: CccPlanningStageArtifact): Promise<readonly CccPlanningOperatorAnswerSource[]> {
  const values = await Promise.all(acceptance.record.envelope.inputs.map((ref) => readCccPlanningStageArtifact(ctx, ref)));
  return cccPlanningRequestSources(values).filter((source) => source.kind === "operator_answer").map(({ ref, text }) => ({ ref, text }));
}

/** Request-consuming roles share the exact accepted answer refs. Stable deduplication preserves the role's explicit packet and blind-review boundaries. */
export async function cccPlanningRequestContextInputs(ctx: Pick<CccPlanningStageContext, "run" | "artifacts">,
  acceptance: CccPlanningStageArtifact, inputs: readonly CccPlanningArtifactRef[]): Promise<readonly CccPlanningArtifactRef[]> {
  const answers = await readCccPlanningOperatorAnswers(ctx, acceptance);
  const refs = new Map<string, CccPlanningArtifactRef>();
  for (const ref of [...inputs, ...answers.map((answer) => answer.ref)]) {
    if (refs.has(ref.artifactKey) && refs.get(ref.artifactKey)!.digest !== ref.digest)
      throw new CccPlanningRefusal("CCC_PLANNING_REVIEWED_BYTES_DRIFT", "request context has conflicting artifact digests");
    refs.set(ref.artifactKey, ref);
  }
  return [...refs.values()];
}

/** A quote must occur exactly once across distinct admitted sources, never across a manufactured concatenation. */
export function resolveCccPlanningRequestQuote(texts: readonly string[], quote: unknown):
  Readonly<{ kind: "resolved"; sourceIndex: number; start: number; end: number }> | Readonly<{ kind: "unresolved" | "ambiguous" }> {
  if (typeof quote !== "string" || quote.length === 0) return { kind: "unresolved" };
  const needle = Buffer.from(quote);
  let found: Readonly<{ kind: "resolved"; sourceIndex: number; start: number; end: number }> | undefined;
  for (const [sourceIndex, text] of texts.entries()) {
    const bytes = Buffer.from(text); const start = bytes.indexOf(needle);
    if (start < 0) continue;
    if (found || bytes.indexOf(needle, start + 1) >= 0) return { kind: "ambiguous" };
    found = { kind: "resolved", sourceIndex, start, end: start + needle.byteLength };
  }
  return found ?? { kind: "unresolved" };
}
