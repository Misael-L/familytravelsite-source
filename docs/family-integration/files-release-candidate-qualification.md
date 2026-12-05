# B03d3a — Files production candidate qualification

The superseding Files artifact is locally qualified. B03d3 remains in progress: its database/Edge/operator admission and fresh recovery/staging bindings are B03d3b. Nothing was deployed, published, enabled or changed in hosted settings. TREK v5.2.2 remains deferred. This follows the [controlled cleanup qualification](files-cleanup-retention-qualification.md).

## Corrected product behavior

Desktop and phone attachment controls now follow live file-edit permission while the planner refreshes. An already rendered picker rechecks current permission before submitting. This closes the cold attachment race found during qualification without retrying an original command. The numbered-day attachment control uses the same live predicate.

A same-Trip Files refresh can await an existing original's validated planner read. Competing original commands and other-Trip reads remain refused. This removes the race when opening Trash immediately after a confirmed change, without changing the original operation ID, replaying a command or weakening read ownership.

The exact sealed artifact passes 128 browser checks: 48 attachment/preview checks, including eight successive attachment rounds on each form factor; 48 selection, scope, cancellation and membership/session-retirement checks; 32 document/export and previous-client recovery checks. These load the actual default App with the production Files writer profile, real public build configuration and its exact response headers. Auth, PostgREST, private Storage and the compiled upload finalizer run only in nonce-owned local services. There is no production Family test in this unit.

The document checks include exact PDF/Markdown/text/unsigned Wallet download behavior, an 18 MiB retained PDF, interrupted originals, independent binary export, old-client refusal to clear unsupported work, and current-client recovery of the same original. This qualifies browser behavior; it does not claim native Wallet installation or an official mobile-device test.

## Database and rollback boundary

All nine original migrations 241–249 and their original rollback files remain byte-for-byte unchanged. The initial schema-only rehearsal revealed that its disposable 187 restore did not reproduce later production ACLs and eight function definitions. It remains unpromoted as production-catalog evidence.

A fresh read-only hosted catalog matches every one of the recorded schema 240 baseline's 1,117 function definitions, owners and effective EXECUTE ACLs. The corrected local rehearsal restores only eight definition byte strings whose hashes already match that pinned catalog, then restores exact recorded function ACLs. No hosted function was modified and no Family/Auth rows or media were copied. The exact 1,117-function baseline is verified before replay.

The corrected rehearsal passes 32 checks: nine ordered migrations, closed cleanup/expiration gates, reverse rollback restoring every preceding function definition/owner/ACL, exact return to 240, and nine exact reapplications. Ten phase catalogs are retained; target 249 has 1,185 functions. The managed migration owner is not a superuser during this sequence. This is a function-catalog and empty pre-admission rollback rehearsal, not a claim that every hosted object or business row was reproduced. After accepted business writes, recovery must preserve new originals and retention/history protections; the empty-fixture rollback is not permission to remove them.

## Artifact and source binding

The build source is `0fac1a574d8ed1972013e512fdc86507ead49f22`, release `family-2026.12.04.2-rc.1`, profile `primary-complete-files-production-v1`. All 3,484 regular artifact files are bound by the complete manifest; their bytes total 221,025,521. Both PDF consumers resolve the reviewed 6.2.108 engine and worker. A real offline clean npm installation supplied 1,693 packages; dependency and lock files did not change. Subsequent source fixes reused that installation.

The final source passes 300 focused client tests with no failure/skip, client TypeScript, targeted lint with zero errors and 13 warnings, 66 source/publication contracts, the artifact scan and the Cloudflare strict dry run. Every one of 19,790 retained website-source files was independently compared to Git for bytes and executable mode. Exactly 1,057 reviewed private files are omitted: one new private rehearsal and one updated existing service fixture; the other 1,055 prior exclusion rows are unchanged. All website/client, adapter, browser and product-test source remains retained. The website archive scan passes; no corresponding source was published.

The private candidate packet binds the actual artifact, headers, all eighteen migration/rollback byte strings, ten function catalogs, canonical cleanup worker sources, source-scope proof and all three exact-artifact browser proofs. An isolated checkout independently verifies those bindings. The previous 240 controller correctly refuses the nine pending migrations. The packet has no execution entrypoint and cannot authorize a rollout.

## Cleanup and next unit

Read-only checks found schema 240 healthy, the dedicated `dispatch-storage-cleanup-15m` cron inactive, and the separate Family exports schedule active. The deployed cleanup Edge is still legacy version 4. That observation is not permanent authority and must be refreshed before admission. The old lifecycle cleanup packaging recipe is not the new retained-file worker package. The next unit must bind the canonical newer worker and install it with cleanup/recovery admission still closed; starting a scheduler or expiring Undo requires its separate reviewed action. Expiration has no application/service-role grant.

B03d3b prepares the superseding 249 database/Edge/operator controller, exact API admission and forward-recovery guards, fresh authority/target/recovery checks, protected inactive website staging and corresponding-source bindings. It then qualifies a concrete coordinated release packet before any activation. New transport/governance originals stay gated. B04/B07 and the actual hosted rollout/QA remain explicit downstream work.

All nonce-owned services from qualification and diagnostics were independently confirmed absent; temporary actor/service credentials were removed, RAM released and the protected source database remains 187. Failed/adaptive outputs are preserved as unpromoted diagnostics. A local private source/candidate checkpoint is preserved; there is no new external backup or hosted database/Auth/media capture. No outside-chat action is required for the next unit.
