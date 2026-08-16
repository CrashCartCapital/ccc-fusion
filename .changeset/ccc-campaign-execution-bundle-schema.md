---
"@runfusion/fusion": patch
---

summary: Add the CCC campaign execution bundle schema with one confirmation digest bound over the complete member set.
category: feature
dev: Introduces ccc-campaign.execution-bundle.v1 (plus member and member-set v1 constants) in @runfusion/fusion core. createCccCampaignExecutionBundle seals a per-member digest, a member-set hash, and a single confirmation digest covering import, workflow, execution policy, target base, and every member route; parseCccCampaignExecutionBundle enforces strict closed-set key validation, contiguous zero-based ordinals, member-digest and confirmation-digest matching, and a derived latest-member-deadline expiry. Refuses partial-set digests, mismatched member digests, and unknown keys. Schema layer only; claiming is a later slice.
