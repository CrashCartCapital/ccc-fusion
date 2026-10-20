import { describe, expect, it } from "vitest";
import type { CccPlanningLiveAuthorityReceiptV1 } from "@fusion/core";
import { nativeCccPlanningPromptPacket } from "../ccc-planning/native-prompts.js";
import { renderCccPlanningPrompt } from "../ccc-planning/prompts.js";
import type { CccPlanningStageArtifact, CccPlanningStageOpen } from "../ccc-planning/stages/shared.js";

const receipt = { omniRoute: { providerIds: { glm53Flash: "flash" } }, models: { glm53Flash: "glm/glm-5.3-flash" } } as CccPlanningLiveAuthorityReceiptV1;
function value(kind: string, text: string): CccPlanningStageArtifact {
  return { text, record: { key: `cccplan-r001-spec-${kind.replaceAll("_", "")}-v01`, envelope: { kind, outputDigest: "a".repeat(64) } } } as CccPlanningStageArtifact;
}
describe("native planning prompt packets", () => {
  it("gives intent a safe decision example and requires exact sealed context references", () => {
    const values = [value("original_request", "Choose a case policy.")];
    const packet = nativeCccPlanningPromptPacket({ roleId: "intent-assessor", inputs: [] } as unknown as CccPlanningStageOpen, values, receipt);
    const { prompt } = renderCccPlanningPrompt("intent-assessor", packet);
    expect(prompt).not.toContain("0".repeat(64));
    expect(prompt).toContain('"context": []');
    expect(prompt).toContain("Copy each context artifactKey and digest exactly from the sealed packet references");
  });
  it("names the original request reference for intent before any operator answer exists", () => {
    const request = value("original_request", "Choose a case policy.");
    const packet = nativeCccPlanningPromptPacket({ roleId: "intent-assessor", inputs: [] } as unknown as CccPlanningStageOpen, [request], receipt);
    expect(packet.requestText).toContain(`packet/${request.record.key}.md sha256=${request.record.envelope.outputDigest}`);
    expect(packet.requestText).toContain(request.text);
  });
  it("renders planner with only explicit sealed input references and the approved writer route", () => {
    const values = [value("requirement_map", '{"requirements":[{"id":"REQ-1"}]}'), value("final_prd", "Do the requested thing."), value("technical_annex", "Keep it small.")];
    const packet = nativeCccPlanningPromptPacket({ roleId: "execution-planner", inputs: [] } as unknown as CccPlanningStageOpen, values, receipt);
    const rendered = renderCccPlanningPrompt("execution-planner", packet);
    expect(rendered.prompt).toContain("packet/cccplan-r001-spec-requirementmap-v01.md");
    expect(rendered.prompt).toContain("glm/glm-5.3-flash");
    expect(rendered.prompt).toContain('"providerId":"flash"');
    expect(rendered.prompt).not.toContain("/Users/");
  });
  it("keeps the initial request and operator answer visible while refusing an unknown text input", () => {
    const values = [value("original_request", "Add the requested command."), value("operator_answer", '{"schema":"ccc-planning.operator-answer.v1","decisionId":"decision","actor":"operator","answer":"Print JSON."}')];
    const packet = nativeCccPlanningPromptPacket({ roleId: "intent-assessor", inputs: [] } as unknown as CccPlanningStageOpen, values, receipt);
    expect(packet.requestText).toContain("Add the requested command.");
    expect(packet.requestText).toContain("Print JSON.");
    expect(packet.requestText).toContain("packet/cccplan-r001-spec-operatoranswer-v01.md sha256=");
    expect(packet.requestText).not.toContain('"schema":"ccc-planning.operator-answer.v1"');
    expect(packet.requestText).not.toContain('"actor":"operator"');
    expect(() => renderCccPlanningPrompt("intent-assessor", packet)).not.toThrow();
    expect(() => nativeCccPlanningPromptPacket({ roleId: "implementation-writer", inputs: [] } as unknown as CccPlanningStageOpen, values, receipt)).toThrow();
  });
  it("renders G7 from the one task named by the native review lineage", () => {
    const values = [value("task_plan", JSON.stringify({ tasks: [{ id: "T1", title: "Hello", description: "Print hello", ownedPaths: ["src/hello.mjs"], proofIds: ["hello"] }, { id: "T2", title: "Other", description: "Other work", ownedPaths: ["src/other.mjs"], proofIds: ["other"] }] })), value("requirement_map", '{"requirements":[{"id":"REQ-1"}]}'), value("proof_results", "proof")];
    const packet = nativeCccPlanningPromptPacket({ roleId: "task-reviewer", lineageId: "review:T1", inputs: [] } as unknown as CccPlanningStageOpen, values, receipt);
    expect(packet.taskContract).toContain("Print hello");
    expect(packet.ownedPaths).toEqual(["src/hello.mjs"]);
    expect(packet.taskContract).not.toContain("Other work");
    expect(() => renderCccPlanningPrompt("task-reviewer", packet)).not.toThrow();
    expect(() => nativeCccPlanningPromptPacket({ roleId: "task-reviewer", lineageId: "review:MISSING", inputs: [] } as unknown as CccPlanningStageOpen, values, receipt)).toThrow();
  });
});
