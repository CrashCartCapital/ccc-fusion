/* FNXC:CccPlanningProofInventory 2026-10-16-09:38: ST2 runs native artifact, dispatch, repair, review-epoch and state-transition ports against fresh owned PostgreSQL. Provider sessions, verifier materialization/oracle and preparation compilation are injected seams: this proves stage orchestration, not live provider or sandbox acceptance. */
const COMMAND = Object.freeze({packageFilter: "@fusion/engine", project: "engine-default", config: null,
  files: Object.freeze(["src/__tests__/ccc-planning-stages-back.real-pg.test.ts"]), platform: "any", needsPostgres: true, timeoutMs: 120_000});
const PREFIX = "back planning stages (ST2, PostgreSQL) > ";
export const TARGETED = Object.freeze([Object.freeze({id: "st2-back-stages", ...COMMAND, closure: "files", expectedNames: Object.freeze([])})]);
export const OFFLINE = Object.freeze([Object.freeze({id: "st2-back-stages-names", ...COMMAND, closure: "names", expectedNames: Object.freeze([
  PREFIX + "ST2 authors publish validated native artifacts and replay spends no additional calls",
  PREFIX + "ST2 G4 rejects an inadmissible graph before reserving any product or technical critic call",
  PREFIX + "ST2 first acceptance seals G0-G5 and native spec_ready without a repair chunk",
  PREFIX + "ST2 a newer spec-ready revision cannot re-seal old model output",
  PREFIX + "ST2 rejects unresolved blocking objections and never seals an unreviewed candidate",
  PREFIX + "ST2 rejection claims native inherited author repairs and fresh critic nodes then re-reviews the repaired closure",
  PREFIX + "ST2 two stagnant re-reviews fail before any third author repair is claimed",
  PREFIX + "ST2 the shared native epoch admits four fresh critic nodes and refuses the fifth chunk",
  PREFIX + "ST2 a repairing author inherits attempts and its third repair is refused before chunk four",
  PREFIX + "ST2 G5 rejects a non-discriminating oracle after bounded native verifier repairs",
  PREFIX + "ST2 native build mode moves through spec_ready to importing without a campaign import",
  PREFIX + "ST2 spec_ready replay rejects a newer unreviewed specification version",
  PREFIX + "ST2 rejects a replayed critic verdict that contains an extra previous-review input",
  PREFIX + "ST2 sandbox prerequisite failure blocks before auditor spend or repair allocation",
  PREFIX + "ST2 an auditor rejection is repaired and adjudicated through spec-author decision records",
  PREFIX + "ST2 preserves freeform model documents while gating their deterministic structured projection",
  PREFIX + "ST2 G4 fails before any auditor call when a final submitted plan violates ownership",
  PREFIX + "ST2 a crash after spec_ready publication resumes the one-way repair-epoch close",
  PREFIX + "ST2 forwards the owning signal through verifier preparation and the oracle",
  PREFIX + "ST2 cancellation awaits the registered oracle child and forbids passing publication",
])})]);
