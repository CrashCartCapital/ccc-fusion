/* FNXC:CccPlanningAcceptance 2026-10-16-10:59: Shared semantic acceptance and answer provenance close the durable native transition and installed status against the same evidence. */
const COMMAND = Object.freeze({ packageFilter: "@fusion/core", project: null, config: null,
  files: Object.freeze(["src/__tests__/ccc-planning-artifact-provenance.test.ts", "src/__tests__/ccc-planning-native-acceptance.test.ts"]),
  platform: "any", needsPostgres: false, timeoutMs: 30_000 });
export const TARGETED = Object.freeze([Object.freeze({ id: "ac-native-acceptance", ...COMMAND, closure: "files", expectedNames: Object.freeze([]) })]);
export const OFFLINE = Object.freeze([Object.freeze({ id: "ac-native-acceptance-names", ...COMMAND, closure: "names", expectedNames: Object.freeze([
  "answer provenance separates current work from historical closure > retains both answers through r3 and retains answered questions and ancestors only in closure",
  "answer provenance separates current work from historical closure > refuses an answer with valid bytes but no native operator fence",
  "answer provenance separates current work from historical closure > refuses a correct answer kind with another decision id, tampered question bytes or no question input",
  "answer provenance separates current work from historical closure > refuses unrelated old planning and unanswered question artifacts even as closure",
  "native planning acceptance at the durable campaign transition > accepts the sealed current candidate with actual native-domain proofs and observed reviews",
  "native planning acceptance at the durable campaign transition > rejects independently empty spec-ready/proof JSON and missing task review despite matching certificate hashes",
  "native planning acceptance at the durable campaign transition > requires one current spec-ready seal instead of selecting a convenient seal among conflicting current artifacts",
  "native planning acceptance at the durable campaign transition > requires the certificate closure to include the spec-ready body's actual reviewed and gate inputs",
  "native planning acceptance at the durable campaign transition > rejects candidate, oracle and judgment identity drift even after recomputing the certificate identity",
  "native planning acceptance at the durable campaign transition > accepts a later revision only with the actual answered-question chain in its sealed closure",
  "native planning acceptance at the durable campaign transition > preserves exact original technical qualification after answering and refuses changed runtime or grant authority",
  "native planning acceptance at the durable campaign transition > requires the actual settled proof rows, not only certificate/proof hashes",
  "native planning acceptance at the durable campaign transition > refuses ambiguous native attempts for the same proof, candidate and campaign fence",
  "native planning acceptance at the durable campaign transition > cannot borrow an answer outside the sealed closure to admit a historical question as current model input",
  "native planning acceptance at the durable campaign transition > requires observed current task-review and final-judge native attempts",
  "native planning acceptance at the durable campaign transition > refuses a self-consistent certificate around empty spec/proof JSON and an unobserved accept judgment",
]) })]);
