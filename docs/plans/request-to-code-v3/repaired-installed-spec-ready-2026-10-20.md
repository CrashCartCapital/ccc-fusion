# Repaired installed candidate and spec receipt — 2026-10-20

Subsequent execution: [the fresh live spec report](./repaired-live-spec-2026-10-20.md) records the human confirmation, successful context repair and later terminal research failure. This file preserves the completed preparation checkpoint.

This checkpoint prepares a fresh live spec proof of the repaired decision-context flow. It does not execute that proof or authorize a control or build trial. The locked October 16 PRD, J01–J05 and V00–V05 remain the complete-product contract; the operator's current request is to install and qualify the repair and return one exact spec receipt digest.

## Candidate and evidence boundaries

The writer is `agent/request-to-code-v3` in `/Users/ryanpappal/03_CODE/ccc-fusion/.worktrees/request-to-code-v3`. The actual installed package was built from clean `08eda0bd4eb11eefcd5a68d65c1285c36fcb6df8`, tree `e3bc5c89f64540a2623f49cb1a4613fe55229904`. Source, scripts, dependency manifests and lockfile match validated candidate `587356b06279ecca5bafe6252bedbe07cfafae20`; the intervening commit records documentation/evidence. Later documentation commits do not change the installed source claim.

The [source validation report](./decision-context-validation-2026-10-20.md) records the zero-digest prompt repair and exact context binding before decision publication, checked display and transactional answer mutation. Its canonical offline proof is Pueue #1451: 51/51 groups, 1,420 assertions, zero failures/skips/non-loopback attempts, clean owned PostgreSQL teardown; report SHA256 `b73218ee6f5a31aca189f9e00cfbbd08c89b76c61f2de9c03e8734feadbcc453`. Fresh independent review accepted the source. That evidence supports the repair; a new live spec is still required.

The new isolated root is `/private/tmp/ccc-planning-i2-20261020-repaired-cmRHNE`. The disposable target is its `target/` child, with no remotes, base commit `d924a77bfafb7641af9019d80fa120833f9c2e72` and base tree `577199f03fd1c02fe38187b85e73708f4ba073a0`. Project registration through the actual installed CLI returned `proj_dab7461ea0e642b4`. No checkout retry was used.

The proof request is `request/spec-request.md`, 1,443 bytes, SHA256 `334ec61dd35ced47e44f4644b0b4c80363aa509eb9a8c49e545542e450d35be0`. It is the same synthetic clarification request that exposed the decision-context failure: it requires a question about lowercase versus preserved case before continuing. The builder's original `request/request.md` is retained separately.

## Actual installed qualification

The installed executable is `/private/tmp/ccc-planning-i2-20261020-repaired-cmRHNE/install/node_modules/.bin/fn`, package `@runfusion/fusion` version `0.73.0-beta.4`. Runtime manifest SHA256 is `40dc06ac80bcb1b94f5aef66cc16a4ec334713a78d4662de72518ac1ed69d05c`. The installed receipt file SHA256 is `2784eafdedd4969f8f54e5758ed6467183f27eead1cd61e7bb22c5413782a7e7`.

The installer used Node 24.16.0, pnpm 10.33.0 and offline npm with lifecycle scripts disabled. It did not globally install the candidate. PiAI 0.81.1 is external; the workspace patch is not carried and keepalive behavior comes from the Fusion receipt adapter. Package/version, tarball, executable, full dist manifest and PiAI bytes are independently rechecked by the installed-runtime verifier.

| Operation | Exact command after the sealed environment prefix | Observed result |
| --- | --- | --- |
| Install, Pueue #1454 | `node scripts/ccc-planning-install-runtime.mjs /private/tmp/ccc-planning-i2-20261020-repaired-cmRHNE/install` | Exit 0; fresh build/pack/offline install and installed CLI checks pass. |
| Disposable target, Pueue #1455 | `node scripts/lib/ccc-planning-disposable-target.mjs --root /private/tmp/ccc-planning-i2-20261020-repaired-cmRHNE --omniroute-base-url http://127.0.0.1:8092/v1 --provision-postgres --pg-bin /opt/homebrew/opt/postgresql@16/bin` | Exit 0; independent target and owned PostgreSQL on port 54860. |
| Native qualification, Pueue #1456 | `node scripts/ccc-planning-qualify-runtime.mjs /private/tmp/ccc-planning-i2-20261020-repaired-cmRHNE` | Exit 0; seven actual installed sandbox probes pass. |
| Project registration | `fn project add r2c-repaired-spec-20261020 /private/tmp/ccc-planning-i2-20261020-repaired-cmRHNE/target --force` using the installed executable and isolated environment | Exit 0; project ID above. |

Install/target/qualification environment prefix: `env -i PATH=/opt/homebrew/opt/postgresql@16/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin HOME=/Users/ryanpappal LANG=C LC_ALL=C PI_OFFLINE=1 COREPACK_ENABLE_NETWORK=0`; install additionally sets `CCC_PLANNING_INSTALLED_NPM_MODE=offline`. Installed administrative/refusal CLI children instead use the existing sealed helper with the new root's HOME/FUSION_HOME/TMPDIR and only the owned database URL. Parent credential/provider/billing variables are excluded.

The native result is `ccc-planning.g0-qualification.v1`, bound to the exact runtime manifest above. All seven probes passed: network-denied, loopback-port-allowed, outside-read-denied, sibling-signal-denied, denied-name-in-root, env-scrubbed and escaper-reaped. Qualification file SHA256 is `53d47337eb530d8bdaf31d51cdc3a4971c43f1a885a079bd79168dc0843ad4fe`; OS build 25G83, toolchain SHA256 `7a489f2ddb6568135a38ccdbe8030bc613166a80f21d5e33e20640deb6aff3ba`. These are synthetic confinement probes, not a campaign certificate or live model proof.

## Gates preserved

- **Spec:** one new unconfirmed receipt only. No new live planning run, campaign certificate, serve process or product model request is part of this preparation. The configured loopback gateway is not freshly provider-probed; availability remains a live-admission question.
- **Control:** no receipt or new trial. The previous active abort left a provider outcome `dispatched_unknown`. A truthful bounded cancellation/terminal-acknowledgement mechanism satisfying J03's exit 0 within 2,000ms remains unbuilt/unproven. No ledger outcome is fabricated or manually promoted to proof.
- **Build:** no receipt, checkout or retry. The one authorized normal checkout retry already failed 126 with `safeexec: BLOCKED (no usable TTY; cannot prompt)`; no equivalent HEAD-changing fallback is authorized.
- **Dashboard and main:** both mandatory terminal proofs have not passed. No dashboard expansion, push, merge, release or publication occurs.
- **Historical trials:** spec `ccc-plan:dfa52bddf27d762b5055d48d` remains failed after answer; control `ccc-plan:86d224dde723e99f67e25d2c` remains manually parked with uncertain provider outcome. Neither is replayed, reset or relabeled. Certificate IDs remain `[]`.

The earlier research-stage failure, intermittent scanner failure and shared port 5432 incident retain their historical uncertainty. This checkpoint does not claim to repair their root causes or authorize shared-service inspection. The 104 worktree inventory is retained; no worktree is pruned or removed without ownership/removal eligibility. The primary checkout remains outside this writer and outside every live build target.

## Limited plugin profile and installed refusal evidence

Pueue #1458 ran supported local `fn plugin install <installed bundled.js> --project proj_dab7461ea0e642b4`, then `fn plugin disable <id> --project proj_dab7461ea0e642b4`, for exactly `fusion-plugin-dependency-graph` and `fusion-plugin-grok-runtime`. All four commands exited 0; `fn plugin list` confirms both project-enabled values are `no`. The install message says “globally,” but its registry is confined to the isolated HOME and owned PostgreSQL. No user-wide installation or external package fetch occurred, and `--ai-scan` was not used.

Both activation attempts still reported `this.options.taskStore.preflightPluginSchema is not a function`. They fail before plugin onLoad/provider registration. This administration defect is not fixed. After every administrative child exited, an exact preview found two `.bundled.reload-1.js` copies. Each regular file matched its original bundled.js bytes. Both copies were reversibly moved into the external root's `evidence/plugin-reload-copies/`; original installed bytes were not changed. The full runtime verifier then passed the original manifest. Default plugin hot reload remains unqualified; this proof uses the explicitly disabled profile.

The actual installed `fn plan start` refused these deliberately invalid negative fixtures. `--confirm-authority` was a known nonmatching constant, never a valid operator confirmation:

| Invalid input | Exit/code | Wall time |
| --- | --- | --- |
| Floating model alias | 1 / `CCC_PLANNING_REJECTED_MODEL_IDENTITY` | 746ms |
| Unapproved protected permission | 1 / `CCC_PLANNING_AUTHORITY_RECEIPT_INVALID` | 733ms |
| Unsupported budget | 1 / `CCC_PLANNING_AUTHORITY_RECEIPT_INVALID` | 752ms |
| Tampered confirmation | 1 / `G0_AUTHORITY_MISMATCH` | 768ms |

Before/after snapshots include target/HEAD/tree/refs/remotes, isolated home and tmp, file hashes/modes/mtime, plus owned PostgreSQL counts. They match exactly; planning runs, tasks and effect turns remain 0. The first pass also refused all four requests, but its harness expected the core `UNCONFIRMED` name instead of the explicit installed G0 mapping. The expectation was corrected from `g0.ts:41` and the four cases were rerun; snapshots across all eight invalid starts also match. No product code or assertions about side effects were weakened.

Preparation-only failures are preserved: Pueue #1457 had a generated helper newline syntax error before any plugin command; the checked helper #1458 succeeded. A draft preview initially expected `UNCONFIRMED` for an empty confirmation, while the exact schema correctly returned `INVALID` at that field. The final checks separately verify the intentionally empty draft refusal and a pure, deliberately nonmatching 64-hex confirmation copy reaching `UNCONFIRMED`. Neither preview executed a campaign or constructed a valid grant.

## Exact fresh spec receipt

The one prepared receipt is `/private/tmp/ccc-planning-i2-20261020-repaired-cmRHNE/authority/spec.draft.json`, ID `r2c-spec-20261020-repaired-cmrhne`. Its `operatorConfirmation` remains empty. The digest independently recomputed from canonical named receipt fields without that confirmation is:

```text
0e338b2d5f7fbd438800e2d74acebf5eea300d4c0e66bf70d101d963dcab6f54
```

This digest is the requested confirmation value; the draft file's own SHA256 is separately `9f5577af0983afb6632a1194bff573a54d1ea5e233b69b3a780e49c1d405d8fa`. The authority file is canonical JSON plus one newline. Its exact scope is spec/full-v2/standard, 1,536 planning calls, zero implementation and review-proof calls, only `glm/glm-5.3`, `glm/glm-5.3-flash`, `minimax/MiniMax-M3`, subscription-unknown accounting, no metered fallback/escalation, and no protected-action entries. It cannot release a build.

Issued/not-before: October 20, 2026 1:18:29pm PDT (`2026-10-20T20:18:29.000Z`). **Admission must begin before October 20, 2026 6:58:29pm PDT**, leaving the fixed 6h20m floor. Execution deadline: **October 21, 2026 1:18:29am PDT** (`2026-10-21T08:18:29.000Z`). Receipt expiry: October 22, 2026 1:18:29pm PDT. Expiry does not extend admission headroom or the execution deadline. Pure fit calculation passes with 14 initial nodes and 1,440 required calls against 1,536 allocated.

No confirmation was synthesized from the user's preparation instruction. Once the human types this exact digest, recheck the unchanged receipt, target, installed manifest, qualification and remaining headroom; only then persist that human confirmation and perform the supported live start. Restart only the exact owned PostgreSQL data directory, launch an owned serve on a verified-free loopback port, and capture a post-serve/pre-admission inventory. The actual installed CLI is required; the placeholder aggregate live-proof wrapper is not evidence. A live answer-to-completion, independent oracle and campaign certificate remain unproved.

## Cleanup and closeout

Owned PostgreSQL PID75745/port54860 was verified by data-directory handle and process command, then stopped with `pg_ctl -D /private/tmp/ccc-planning-i2-20261020-repaired-cmRHNE/pg -m fast -w stop`, exit 0. `postmaster.pid` is absent, `pg_ctl status` returns 3/no server, and lsof finds no listener on 54860. Data/project registration are retained for the later confirmed proof. No serve process was started; all preparation Pueue jobs are terminal. Shared port 5432 and reserved port 4040 were not touched.

Exact command/output receipts, qualification, refusal snapshots, preparation failures, cleanup evidence, the unconfirmed draft and its independent digest check are copied and byte-verified in `.archive/custody-20261020/repaired-installed-spec/manifest.json`. Large unchanged plugin copies and the installed package/data remain in the external root; they are not added to Git. All 104 worktrees are retained; none was pruned. No push, merge, release or publication occurred.

Current acceptance: V00 NOT PASSED; V01 negative admission/refusal PASS on this repaired image, positive/idempotent admission NOT RUN on this image; V02 historical FAIL / repaired live proof NOT RUN; V03 PARTIAL/FAIL with no new trial; V04 BLOCKED; V05 BLOCKED. New live run IDs and campaign certificate IDs are `[]`. This preparation is complete; complete-product delivery remains partial.
