---
"@runfusion/fusion": patch
---
summary: Add the CCC campaign execution bundle status surface and consumed-custody transition with typed refusals.
category: feature
dev: New ccc-campaign execution-bundle-status.ts and execution-bundle-custody.ts in @runfusion/fusion core. describeCccCampaignExecutionBundle surfaces ONE confirmation digest plus per-member custody (claimed/executing/done/refused, consumedAt, refusalReason) and refuses unknown bundle ids with a typed refusal. recordCccCampaignBundleMemberConsumed performs a pure claimed-to-executing-to-terminal transition inside the store transaction boundary, refusing cross-member drift, claim-token mismatch, not-claimed, and already-consumed cases; one member's consumption never alters siblings. Store-agnostic seam mirrors the S02 claim store; PG wiring is a later slice. Additive types appended to types.ts (custody member row + refusal unions).
