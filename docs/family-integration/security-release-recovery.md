# Security release recovery checkpoint

The operator-account enrollment prerequisite is complete and verified through a read-only management check. Work resumes on the existing Family baseline; the inspected v5.2.2 upgrade remains deferred. The older v5.2.1 merge is preserved as a reference. No hosted account, Auth configuration, schema, Edge Function or website change was made during enrollment verification.

## S08a: cold database restore verified

The preserved `pre-new-trip-cutover-20261125` generation is available. Its custom database archive and **verified-object manifest** match `COMPLETE.json`. The latter digest describes `verified-objects.jsonl`, not the separate capture worklist `snapshot/objects.jsonl`. The backup remains unchanged. Individual media files were not rehashed or uploaded in this batch.

A new PostgreSQL 17.12 target restored the database archive with its explicit owner, ACL and RLS statements intact. The original 32 role records and 22 memberships match. The source database's UTF8/ICU locale and JWT-expiry setting were reproduced. The copied `postgres` role was temporarily elevated inside the restore transaction for platform-owned objects and returned to its archived NOSUPERUSER state before commit. Extension ownership by the local bootstrap operator is a reconciliation detail, not proof of managed-platform parity.

All **273 archived column projections and 298,940 rows** match by sorted per-row SHA-256 multiset, retaining duplicate multiplicity. COPY parsing uses LF record boundaries and preserves whitespace and Unicode inside values. An independent SQL count confirms the total. All six archived sequence values and `is_called` flags match without advancing a sequence. The restored baseline has 181 migrations and 77,040 Storage metadata rows.

The target guard in `scripts/family/recovery_target.py` binds the new immutable container ID, image, nonce, OS user and storage profile. Four tests cover 45 refusal scenarios for substituted targets, preexisting resources, networks, published ports, mounts, privileges and unbounded RAM. Every database command revalidates the physical target. Existing synthetic-data guards, including their production-fingerprint refusals, are unchanged.

Docker's persistent data disk is full: the initial new empty target stopped during `initdb`, before importing the backup. Only that task-created container and empty volume were removed. The accepted rehearsal uses a fresh 1 GiB data tmpfs with a 2 GiB container limit, no network, no published ports, no host bind mounts, a read-only image and no attached Auth, Storage or Edge services. Cron execution and the pg_net worker target are disabled. The RAM copy was discarded after verification; no unrelated container, volume, image or cache was deleted.

The [recovery evidence](evidence/trek-521/s08a-cold-database-recovery.json) binds the source guard, archive, comparison and private executed recipe hashes. Raw SQL, Auth records, per-table fingerprints, account details and creation receipts remain private, outside source publication.

## S08b: exact migration replay verified

A second new, guarded RAM target restored the same archive and verified the full baseline again. All ten pinned files after schema181 replay successfully to candidate191, including the five already deployed changes and five pending security migrations. Source files and catalog hashes are unchanged.

Each migration runs through a direct `postgres` login with `is_superuser=off`; replay through `SET ROLE` from the bootstrap account is refused. The role's source attributes and memberships remain intact. Supautils 4.0.0 reproduces all 20 effective settings from the read-only hosted inventory, using local configuration reload and role-specific session preload. A rollback-only probe proves that delegated policy creation on `storage.objects` works, while policy creation on an unlisted foreign-owned table and elevation to the platform superuser fail. The initial archive restore's temporary elevation is separate from migration execution. Local extension ownership remains a platform difference.

For **each of the ten files**, an injected division-by-zero after its DDL and migration-record insert proves that schema, owners/ACLs and ledger roll back together. The successful attempt then commits the exact source and its receipt atomically. `scripts/family/recovery_migration.py` verifies the filename, immutable source hash, explicit transaction boundaries and direct migration login. This helper is scoped to these pinned files, not a general SQL parser. The rehearsal stores the complete original source as one ledger `text[]` element; it does not claim to reproduce Supabase CLI statement splitting. All 181 original ledger rows remain identical.

The existing session, assurance, flexible-calendar and cover SQL suites pass **146 assertions** on the restored candidate with rollback-only synthetic fixtures. All 28 archived Storage object policies remain unchanged alongside eight new restrictive policies for authenticated callers. After the suites, all **273 original column projections/298,940 rows**, 32 role records, 22 memberships and six sequence states still match; the final schema fingerprint matches the pre-suite candidate. New columns and tables are outside the original projections and are covered separately by the pinned DDL and contract assertions. Transaction failure recovery does not prove a post-activation downgrade.

Eight operator helper test methods pass, including the physical guard's 45 refusal scenarios. The task-created container was stopped and removed after verification, discarding its RAM data. No existing resources were pruned and no Docker setting changed. The [S08b evidence](evidence/trek-521/s08b-restored-migration-replay.json) binds the replay, source and private recipe/proof hashes. It does not include raw records or credentials.

### Docker capacity

Docker Desktop's virtual disk is configured for 61,035 MiB, approximately 64 GB. The read-only inventory reports 40.76 GB in volumes and 15.76 GB in images, with 141 volumes/132 in use. Retained local data and cached images explain why another database initialization exhausted that disk; these totals do not identify which individual volume could safely be removed. Docker reports only 339.3 MB of volumes reclaimable, separately from 4.899 GB of images. Its “in use” designation can include retained stopped containers and does not mean all those databases are currently running.

The limit can be increased in Docker Desktop Settings → Resources/VM resources → Advanced → Disk usage limit, as described in [Docker's settings guide](https://docs.docker.com/desktop/settings-and-maintenance/settings/#vm-resources). Applying resource changes may restart Docker. No resize, cleanup or pruning is necessary for the completed RAM rehearsal, and none was performed.

## Remaining release work

The source catalog has 191 pinned migrations; production still has 186. **S08b's offline replay is complete; the five pending security migrations are not deployed.** S08c's capture and staging checkpoints are complete below; rollout controls remain to qualify. Do not reset or repoint an older retained target. Deferred upstream reconciliation and existing gated Family workflows remain separate unfinished work.

The fresh capture, media verification, website staging and source companion are recorded below. Controlled-rollout and failure-recovery qualification remain incomplete. A newer schema cannot be recovered solely from an older generation. Storage metadata verification does not establish full file-byte restoration or complete project recovery. Hosted acceptance and activation remain separate gates.

The hosted Auth configuration is now readable. A one-field policy candidate with expected prior state and rollback is prepared privately. It has not been applied. Password-flow acceptance and the exact production decision belong with the prepared release; enrollment completion does not authorize incidental changes to other Auth settings.

## S08c1: fresh recovery generation and replay

`/Volumes/FamilyTravel Backup/pre-security-cutover-20261128` captures schema 186 at `2026-11-28T20:58:50.453805Z`. Its database archive is 33,397,498 bytes, SHA-256 `9712d0a626bde1a2b712f16b013a94b5619b142b5cbd202b196fc70e5dfd4886`. The database dump and Storage worklist share a read-only repeatable-read snapshot. A CLI-managed temporary login supplies verified TLS/read-only connections; credentials remain in memory. Existing Auth accounts and their passwords were not changed.

All **77,040 media objects / 30,091,759,257 bytes** match reusable prior identities/version/size/ETag. They were copied into the independent generation and rehashed, with zero downloads, rejects or failures. A separate read-only verifier reopens the completed generation and verifies the database/source commitments and every stored object again. Earlier generations and the incremental tooling are unchanged. The verified-object manifest remains `6e07975fc315c002b6378d874cd86458d8da67030ee4c5f6d5268049aca3bf8e`.

A new guarded no-network RAM copy restores this fresh archive. All **276 archived projections / 300,227 original rows** match. The five pending files replay from 186 to 191 as the managed nonsuperuser, each with an injected-failure schema/ledger rollback before successful application. All **146 rollback-only SQL assertions** pass; original rows, 32 roles, 22 memberships and six sequence states remain preserved. All 29 archived Storage object policies remain with four added restrictive policies. The task-created RAM target was removed afterward.

This is a verified recovery point, not a write-frozen cutover barrier. Media-byte upload and full managed-project restoration are separate unproven scopes. Recheck current state and refresh recovery at the controlled release window where needed.

## S08c2: exact inactive website candidate

Source `fe36f1a5ec5c33c97b203da101fa6b1b1152eb8a` builds as `family-2026.11.28.1-rc.1` with the existing production writer profile and the selected MapLibre-only distribution. The fresh website-only export, npm install/build, source/dist scans and GL-split check pass. The 3,798-file artifact manifest is `28b4d59a31aac8f15f3543daed740215034190ae09aa5b9e713327dc9410a05b`.

Four desktop/phone checks run against those exact assets through qualified Wrangler 4.169.0 on loopback: headers/no-store metadata, real HEIC conversion, Blob workers, image previews and sandboxed print frames. The separate Playwright Chromium cache was absent, so the same test bodies ran successfully with installed Chrome. These are artifact checks, not a new real Auth or full application acceptance claim.

Cloudflare version **`0b939906-1e8c-48c5-91dc-9aee6875127e`** is uploaded but inactive. Anonymous checks of its root, dashboard and direct JavaScript entry all redirect to owner Access. A fresh Chrome context also confirms the existing gate. An initial Python-default User-Agent received Cloudflare 1010 before reaching Access; the descriptive verification client resolves this under [Cloudflare's documented client guidance](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/error-1010/), without changing security settings.

The version-bound corresponding-source offer is prepared as `source-20261128-fe36f1a`; its retained Git-file manifest matches the source used for the fresh build, with the same 636 private exclusions. It has not been published. Production remains on `55b5e0a2`, release `family-2026.11.26.3`, with unchanged entry hash `0188efd766cfbea51c3a92761d9e206c66a7257306e70a5acf5d8d1246f26d65`.

## S08c3: next controlled-rollout qualification

The exact five SQL files, three Edge candidate/preimage sets, previous website version, selected role settings and one-field Auth-policy previous/target values are preserved privately. The current Auth recheck still has signup disabled and leaked-password protection off; no policy patch was applied. The [checkpoint evidence](evidence/trek-521/s08c-recovery-staging-checkpoint.json) binds these inputs and the executed private recipe/proof hashes without publishing credentials, function bodies or data records.

Before S08d, qualify the current controlled write pause/drain, deployment order, old-client compatibility and failure recovery. Preserving a preimage is not proof that a post-activation downgrade is safe. Keep the new security fences when recovering the website; do not silently restore weaker SQL/Edge behavior. Current exports and the paused cleanup scheduler are unchanged. Production migrations, Edge replacement, Auth patching, source publication and activation remain later release actions.

### S08c3a: transaction-safe maintenance composition

The older maintenance procedure installs a temporary Data API request hook. The first pending migration deliberately refuses an unrecognized hook so it cannot silently replace an existing check. Replaying that file under the old pause reproduces SQLSTATE `55000`. This is an operator sequencing conflict; the pinned migration and its source catalog remain unchanged.

`scripts/family/maintenance_replay.py` now generates the bounded SQL recipes for this exact five-file release. It provides no connection or execution facility. Every executed rehearsal command still passes the physical recovery-target guard and uses the direct managed nonsuperuser login. The window is bound to a private nonce, the schema-186 version digest, the captured export state, restrictive Storage policies and the temporary guard's definition hash. Unexpected or modified controls are refused.

For the first migration, clearing the temporary role setting, executing the unchanged source, writing its migration receipt and reinstating the pause all happen in one transaction. A second connection observes the committed pause while the migration connection holds its uncommitted setting change. The other four files keep the same committed pause. Failure after candidate DDL, receipt and reattachment rolls back all those changes together.

The new offline restore passes **61 maintenance checks**. Each of the five files passes injected-failure rollback, wrong-window refusal and successful application while writes stay paused. Ordinary anonymous/authenticated Storage INSERT/UPDATE/DELETE operations are tested with rollback-only positive fixtures. Those fixtures reproduce the platform's `storage.allow_delete_query` operation setting without removing its delete trigger or weakening existing policies. Modified guard definitions and policy predicates are also refused. Twelve test methods across the maintenance and existing recovery helper suites pass.

Aborting before the first migration restores the exact original schema, ledger, export ACLs, scheduler state and request setting. Partial schema counts 187–190 deliberately remain paused. Reopening schema 191 retains `public.check_family_api_session` and all new restrictive policies. The reopened schema fingerprint equals the previously qualified candidate, `ca272cfde63cf4da7e4bced8d57ff4ea7ab0f93edb78e1c0992e7ec4dc70fc28`. All **146 SQL assertions** pass again; all **276 original projections / 300,227 rows**, 32 roles, 22 memberships and six sequence states remain preserved. The task-created RAM target was removed after verification.

The [maintenance evidence](evidence/trek-521/s08c3a-maintenance-qualification.json) binds the helper, migration, private recipe and executed proof hashes. Raw records, control nonces and restore SQL remain outside source publication. Neither production nor the existing inactive website candidate changed in this batch.

### S08c3b/c: remaining service and release qualification

The SQL result does not establish a service-wide media freeze. The Data API hook does not apply to Storage or Realtime, as [Supabase documents](https://supabase.com/docs/guides/api/securing-your-api). The trusted service role bypasses Storage RLS, and `save-trip-cover` can have admitted a request before maintenance while it is still reading or uploading its body. Export cleanup/build work also spans API calls. Two empty database polls cannot establish that this work is finished.

S08c3b must qualify real HTTP admission, config-cache reload and drain behavior using synthetic service fixtures, including the service-role paths and any outstanding signed/resumable uploads. The current application has no signed-upload creation call site; this is not proof that no outstanding token exists. Supabase documents a [400-second paid Edge worker wall-clock limit](https://supabase.com/docs/guides/functions/limits) and [two-hour signed-upload URL validity](https://supabase.com/docs/reference/javascript/storage-from-createsigneduploadurl). Those bounds inform a concrete drain protocol; they are not a replacement for testing it. No hosted pause or wait was initiated in this batch.

S08c3c then binds the five-file sequence, three Edge replacements, one-field Auth patch, exact website/source offer and old-client behavior into one execution plan with failure checkpoints. Website rollback alone must retain the new database/Edge security fences. Hosted acceptance and activation follow those qualifications. No outside-chat action is currently required.

### S08c3b1: real HTTP and Storage barrier

A new, unlinked service fixture reconstructs the 186 source migrations with GoTrue, PostgREST and Storage. Identity and media tables are empty before creating test accounts and bytes. All published service ports are verified as loopback before seeding. Three bounded RAM volumes retain database, Storage and configuration state; a small networkless keeper preserves them across test restarts. Native cron is installed with inert job inventory and execution disabled. No Family backup records, photos or hosted credentials are imported into this service stack.

Fifteen real HTTP checks reproduce the admission boundary. PostgREST reloads the pause and returns `PT503` for anonymous, member and service POST requests; ordinary authenticated Storage uploads and new signed-upload admissions are refused. However, a signed upload issued before the pause and a trusted service-role upload still succeed. RLS policy closure alone is therefore insufficient for the capture window. A rollback-only grant probe also confirms that the migration role's attempted REVOKE does not remove the owner's preexisting service grant; that ineffective approach is not used.

`scripts/family/media_barrier.py` generates a bounded owning transaction. It takes SHARE locks on bucket/multipart tables and EXCLUSIVE on `storage.objects`. Ordinary reads remain possible before policy DDL. In the real concurrency case, six Storage backends wait behind that owner while the committed metadata digest and original overwrite/delete bytes remain unchanged. A complete custom database dump finishes under the barrier **before** DDL starts. Policy DDL can upgrade to ACCESS EXCLUSIVE, so later metadata inspection uses the owning connection and maintenance reads may be interrupted.

The five unchanged migration/receipt fragments run in that **same** transaction. This replaces separate per-file commits for the media-protected release: waiting native writers can hold locks that prevent a separate connection from creating policies. The historical S08c3a per-file tests remain valid; they are not a substitute for this owning-group protocol. A fault after all five bodies and receipts proves full schema, ledger and request-setting rollback to 186. In the successful group, other connections still see 186 until one COMMIT installs 191 and releases the media barrier. The API pause remains installed until explicitly reopened.

Twenty-three further service checks cover original-byte reads, heartbeat PID/backend/transaction identity, frozen dump, atomic visibility, release and secure reopening. Signed creation/overwrite, service upload/delete and bucket creation complete with HTTP 200 after commit. A resumable upload created before maintenance gets HTTP 403 on completion while the ordinary RLS fence remains active. After reopening, the real child member is identified correctly, and retiring that real synthetic session makes the permanent Data API hook return 403.

The native stack passes 110 security/session SQL assertions. Its calendar suite initially lacks the Mexico reference row required by the harness. After removing that stack, a new guarded offline RAM target restores the frozen **synthetic** archive, reproduces platform role metadata and seeds Mexico/MX/MEX exactly as the established local runner does. The same atomic group and all **146 SQL assertions** then pass. No HTTP/Auth/Storage services attach to that copy. A restore also reverses the policy role array; the operator guard now checks an exact two-role set rather than array ordering. Positive reordered-role and negative missing/extra-grantee SQL checks pass. Fourteen helper test methods pass.

The [service-barrier evidence](evidence/trek-521/s08c3b1-service-media-barrier.json) distinguishes the native checks, final offline regressions, pre-correction guard snapshot and final helper. It records hashes and failed-approach corrections without publishing tokens, raw records or archive contents. All five task service containers, the keeper, three RAM volumes, scoped network and offline RAM target are removed. Every preexisting container ID and volume name remains present. Docker allocation, retained stacks, earlier backup generations, production and the inactive website candidate are unchanged.

This is local qualification with the cached Storage 1.62.5 runtime, not hosted-service or native-device acceptance. The helper has no connection/execution facility. Loss, timeout, rollback or commit of its owning transaction invalidates its receipt; do not continue a capture or activation using a stale receipt. S08c3b2 still needs already admitted Edge cover/export work, streaming-body/drain races, retry behavior and lease-loss recovery. S08c3c still needs the concrete production adapter/deadline, sequence and prior-client compatibility. No production change or outside-chat action is required for the completed local checkpoint.

## S08c3b2a: admitted Edge work and export attempt correction

This checkpoint uses the actual `save-trip-cover` and `dispatch-family-exports` entrypoints in cached Supabase Edge Runtime v1.74.2, with all 17 remote SDK modules verified against `supabase/edge-qualification.lock`. A local gate proxy forwards requests to real synthetic GoTrue, PostgREST and Storage services; it can hold a request or lose its response after the upstream commit. No SDK or database dependency is replaced by a mock. Gateway deployment, device behavior and hosted concurrency are not qualified by this fixture.

The old export handler reproduced a data-loss defect: completion committed, its acknowledgement was lost, and the handler removed the already completed artifact. The recorded job stayed `completed` while downloading its object failed. The candidate preserves immutable per-attempt bytes, retries the exact completion once, and counts success only after an explicit `ok: true`. A doubly lost acknowledgement may therefore report a failed dispatch even though the job completed; it preserves the file and cannot demote the completed job.

The CLI-created forward migration `20261128223911_family_export_attempt_fencing.sql` reuses the existing monotonic attempt counter and gives each worker invocation a fresh UUID. Service-only versioned claim/build/complete/fail commands enforce that pair, the ten-minute lease and job expiry. A claim takes one job with `SKIP LOCKED`; crashed fifth attempts become terminal. A replacement uses a distinct immutable object path. The old unfenced claim/complete/fail commands lose service execution privilege. No existing trip, day, person, Family or export-job table is rewritten.

The download lookup now returns the completed attempt number. The signer accepts only that exact attempt path with the authorized Family/job/digest/size; it also preserves existing legacy filenames. A second fresh schema192 service fixture verifies the complete owner request, dispatch, signing and anonymous signed-URL retrieval, including denial after global sign-out. Its 12 checks complement the first 23 admitted-work checks; three more checks verify a lost upload acknowledgement preserves bytes and a later attempt publishes separately. All 38 real Edge checks pass.

A real processing export atomically refuses maintenance admission. After it drains, a slow cover request already admitted by the user API waits for the metadata lock. When that lock releases while maintenance remains active, its final registration returns 503; exact bytes remain available and a retry registers once after reopening. The same owner must still hold the media barrier through capture and migration work; these tests do not qualify the controller's connection-loss handling.

**Release target correction:** there are now six forward files and target schema 192. The original five files and their 186→191 owning-transaction proof remain unchanged. The new file passes ordered synthetic application and a separate injected-failure rollback, but the six-file maintenance adapter, fresh archived-data replay and deployment sequence are not yet qualified. The earlier inactive website candidate and its three-Edge release receipt must not be treated as approval or proof for this expanded release. The export dispatcher is an additional Edge replacement whose exact hosted preimage still needs capture.

The export admission fixture first loaded the four new functions temporarily on the 186 ledger to isolate the handler correction. That deliberate out-of-order setup caused the old reopen recipe's exact ACL check to refuse restoration: the new migration retires a legacy grant the old recipe assumes it should restore. Only the private synthetic fixture restored its captured preimage; the canonical guard was not loosened. The cover-only window then used the original claim ACL and unmodified normal reopen recipe. Subsequently the temporary functions were removed, the original ACLs restored, and all six unchanged forward files applied in their actual order through the local CLI. SQL acceptance runs at schema 192. This is not a qualification of the old operator for schema 192.

Remaining before rollout:

- Finish retryable cleanup and bounded retention of abandoned attempt artifacts. Failed/uncertain artifacts are deliberately preserved; the old expiry worker only deletes the job's published path. That gap blocks rollout of this dispatcher candidate.
- Qualify media owner disconnect, timeout, challenge/replay rejection and a controller that stops capture/commit when its lease is lost.
- Extend the hash-pinned maintenance adapter to the exact six-file group and new service grants. Re-run archived-data recovery and failure cases; preserve the permanent session hook at secure reopening.
- Capture the dispatcher preimage, bind all database/Edge/Auth/website inputs, and qualify prior-client and forward-failure behavior before hosted acceptance.

The [admitted-Edge evidence](evidence/trek-521/s08c3b2-admitted-edge.json) separates the original reproduction, real handler checks, SQL contracts, source pins and fixture-only limitations. No hosted settings, database migrations, Edge Functions, source offers or Cloudflare versions were changed.

The final schema192 checks include 24 export SQL assertions, the existing session/MFA/calendar suites, ten download/dispatch guard tests and clean local security advisors. The provenance regression also exposed two stale test expectations (16 patches versus the manifest’s 20); those assertions now read the reviewed manifest counts and both targeted reruns pass. The other 65 cases had passed. Neither the provenance verifier nor its source/hash checks was relaxed.

## S08c3b2b: durable export artifact retirement and cleanup

The actual previous dispatcher reproduced the remaining retention defect: Storage deletion failed, the job was already marked expired, and the next dispatch no longer returned that object for deletion. Its private file remained present. The new dispatcher uses a durable cleanup outbox instead of that one-shot expiry endpoint.

`20261128230529_family_export_artifact_retention.sql` adds one private, RLS-enabled table in `family_auth`. Its key is the immutable Family/job/attempt identity (attempt zero denotes a retained legacy filename); the canonical object path is generated from that key. Service credentials have no direct table privileges. Three service-only commands claim, confirm and retry cleanup. The minimal retirement record deliberately has no owner foreign key: it must survive deletion of the export job or Family and prevent delayed bytes from becoming downloadable again. It contains identifiers, lease/retry state and a bounded error code, with no snapshot contents or credentials.

Each pass expires at most 100 jobs, discovers at most 100 new/reappearing canonical objects in `family-exports`, and claims at most 25 deletions. A partial due-work index and unique path index support the queue and lookup. Active upload attempts and unexpired published paths are preserved. Eligibility is checked again under the same job-row lock used by completion and reclaim; a locked owner is skipped rather than treated as missing. Existing pending retries do not consume discovery capacity. Failures remain durable with backoff capped at one hour, and a fresh token fences each ten-minute cleanup lease. There is no terminal failure that silently discards a deletion.

All byte operations use the Storage HTTP API. The migration only reads Storage metadata; it adds no Storage trigger and changes no Storage schema or records. This follows [Supabase’s Storage schema guidance](https://supabase.com/docs/guides/storage/schema/design) and [deletion guidance](https://supabase.com/docs/guides/storage/management/delete-objects): removing metadata directly would not remove the underlying bytes.

The worker confirms metadata absence after an API delete and retries an exact acknowledgement once if its response is lost. A success response with bytes still registered does not complete cleanup. A stale worker cannot change a replacement’s receipt. Path retirement is permanent even after confirmed absence: a delayed service upload may reappear physically, but completion and signing reject the retired path, and discovery requeues it for API deletion. This provides eventual cleanup when services recover; an outage can delay physical removal. Names outside the exact canonical export format and objects in other buckets are preserved for review.

Byte deletion/absence is qualified on the pinned, nonversioned Storage fixture. Hosted bucket/runtime compatibility remains a release preflight check; this does not establish purge semantics for object-versioned buckets.

The candidate worker response keeps `expired` as the number of jobs transitioned this pass and reports `cleanup_claimed`, `cleanup_deleted` and `cleanup_failed` separately. The old `expired_deleted` field was private cron output with no website consumer; it is replaced because cleanup also covers abandoned attempts and ownerless artifacts. User request, authorization, signing and download APIs retain their existing contracts.

The synthetic fixture loads all seven forward files in order to schema 193. Before actual service acceptance, a fault after the new DDL and its exact CLI receipt proves rollback to the original schema192 functions, ACLs, ledger, job rows and Storage metadata; the new table/functions disappear. Reapplication of the unchanged source reproduces schema193. The earlier six forward files remain immutable.

**Passed:** 37 actual Edge/Storage checks; 34 retention SQL assertions; the existing 24 attempt assertions and session/MFA/calendar suites; nine cleanup transport cases and ten existing dispatch/download guard cases. Local security advisors report no issues. The native cases include failed/ambiguous deletion, false success, acknowledgement replay, competing workers, a locked live owner, abandoned-attempt collection before expiry, later byte reappearance, owner deletion, legacy paths, namespace exclusions and the complete MFA request→dispatch→signed-download flow.

The [retention evidence](evidence/trek-521/s08c3b2b-export-retention.json) binds the reproduction, source pins, migration/failure proof, native checks and cleanup of the synthetic fixture. Production and the earlier inactive website candidate remain unchanged.

**Next:** S08c3b2c media owner connection loss, timeout and challenge/replay qualification; then extend the exact cutover adapter and archived-data rehearsal to **seven forward files / schema193**. The adapter must account for the new cleanup command grants and active cleanup leases. The previous five-file owning-transaction proof and six-file synthetic application are historical evidence with their recorded scope, not approval or qualification of this combined release. The dispatcher remains an additional Edge replacement requiring its hosted preimage and final release binding.

## S08c3b2c: bounded media capture and commit controller

`scripts/family/media_control.py` adds a transport-neutral controller. It accepts an already guarded, exclusive physical database session; it contains no connection string, credentials, target selection or production CLI. The channel must honor bounded request/abort operations and must never reconnect, retry a statement or distribute a batch across sessions. Capture cancellation, hashing, quarantine and HTTP canaries must also be bounded by the supplied adapter. The total monotonic deadline cannot be extended by a successful heartbeat.

Acquisition first checks fresh anonymous, member and service Data API requests for HTTP 503 / `PT503`. `DISCARD ALL` refuses an existing transaction, including a read-only transaction that has no assigned transaction ID. SQL pins `search_path` to `pg_catalog`. Each probe carries a new one-use challenge, operation scope and expected migration count, and verifies the original backend PID, backend start, transaction start and assigned transaction ID. It checks actual granted relation locks rather than accepting a previously saved receipt. Loss of locks after a savepoint rollback is refused even when all four identity values remain unchanged. The lock modes follow [PostgreSQL's documented conflicts](https://www.postgresql.org/docs/17/explicit-locking.html).

Drain checks clear the statistics snapshot and require `track_activities` plus effective `pg_read_all_stats` privileges. They refuse older `authenticator` transactions, queued/processing or locked export jobs, prepared transactions, multipart uploads and unsettled cleanup leases, including expired leases awaiting settlement. PostgreSQL's [activity visibility and snapshot rules](https://www.postgresql.org/docs/17/monitoring-stats.html) matter here: a partial or cached view cannot prove drain. The qualified fixture uses the `authenticator` login for Data API requests; the release adapter must verify the hosted runtime/login assumptions. This is a media capture barrier, not a global freeze of Auth or every managed platform service. New reads and Storage writers waiting behind the owning locks are allowed.

Fresh pause checks and challenged owner/drain probes run during capture and again after the completed file is hashed. The controller cancels and quarantines a capture on owner loss, timeout, stale/replayed response, changed role, renewed export work or pause drift. A saved receipt cannot resume another controller. An inline server-side identity/lock/window/drain assertion immediately precedes the migration group and COMMIT, closing the gap between a successful probe and a subsequently replaced connection.

The write profile is deliberately named and restricted to the historical **five unchanged files, schema186→191**. It does not claim to qualify the current seven-file release. A successful group remains uncommitted until explicit COMMIT; a fault rolls back the group. A lost commit acknowledgement invalidates the controller and capture but preserves the actually committed schema and API pause. Inspect the ledger and recover forward; never retry the COMMIT blindly, reopen admissions automatically or restore weaker authorization preimages.

Three new synthetic service fixtures exercise real PostgreSQL, host `pg_dump`, Data API and Storage HTTP behavior. The recorded groups contain 47 service assertions, including real statement/idle timeouts, connection replacement, replay, same-identity lock loss, concurrent export work, a queued Storage upload and fresh recapture of its committed metadata. Thirty-eight of these assertions are repeated against the completed controller in a fresh fixture. Both acknowledged and deliberately unacknowledged commits are inspected from an independent connection. Separate schema193 checks qualify only the read-only drain query against the actual cleanup table; they are not a seven-file capture/cutover proof.

The final repetition first refused acquisition because the fixture's just-returned HTTP canary still had an active Data API transaction. Schema186 and the pause remained intact. The fixture transport now gives those requests a bounded settling opportunity before returning the canary result; the controller's independent transaction/lock/drain assertions remain unchanged. A deliberately older API transaction is still refused. This transport detail must be qualified explicitly in the production adapter, rather than treating HTTP response arrival as proof of transaction completion. A test-driver invocation also omitted the required commit mode; it failed before opening the scenario and was rerun with the explicit `success` argument.

All 34 helper tests pass: 20 controller cases and 14 existing barrier/maintenance/recovery cases. The recovery regression had a stale literal expecting ten migration deltas after its archived cutoff; it now compares the exact independently derived import-plus-forward manifest set, including the two new export files. The source/hash verifier is unchanged. At schema193, the retention, attempt, session, API-assurance and flexible-calendar suites also pass, reporting 198 SQL assertions in total.

The [controller evidence](evidence/trek-521/s08c3b2c-media-controller.json) binds the final source, individual native proofs and fixture cleanup. No hosted migration, Auth patch, Edge replacement, source publication or Cloudflare activation occurs in this checkpoint.

**Next: S08c3c.** Extend the hash-pinned window, service grants and maintenance recipes to the exact **seven-file / schema193** release, qualify the guarded physical-session production adapter and concrete deadline, replay the fresh archived data with failure recovery, and bind the four Edge replacements, Auth policy, prior-client behavior and website/source candidate. Use a qualified direct or session connection for the owning transaction, consistent with [Supabase's connection guidance](https://supabase.com/docs/guides/database/connecting-to-postgres). Hosted preflight, acceptance and rollout remain later actions.

## S08c3c1: exact seven-file profile and archived-data rehearsal

`release_maintenance.py` and `release_media.py` introduce an explicit schema186→193 profile. The historical five-file recipes retain their scope. The controller shares its existing challenge, deadline, owner-loss and capture machinery; its seven-file subclass refuses the historical apply/commit methods. All seven files and their manifest hashes are checked before sending the group. No migration or Edge Function source changes in this checkpoint.

The temporary `family_release193` schema has a singleton window record and one normalized command record per export function. Both tables have RLS and deny client/service table privileges. The window pins the baseline's complete migration receipts, the exact expected forward receipt prefix, the seven-file catalog, quiescent export-job contents, the request guard and the scheduler configuration. It rejects changed receipts, export jobs, privileges, policies, cron state and foreign windows. ACL comparison normalizes array order while preserving grantor, grantee, privilege and grant-option semantics; effective execution privilege is checked separately.

Maintenance closes all six existing service export commands, including completion/failure and read helpers. The source migrations create four v2 commands and three cleanup commands; their intended ACLs are captured once and temporarily closed within the same owning transaction. All thirteen remain closed after group commit while the API and scheduler stay paused. Abort at186 restores the original six ACLs and scheduler. Secure reopen at193 restores the nine intended worker commands while keeping legacy claim, completion, failure and expiry disabled. It preserves the permanent session hook and restrictive policies. Partial releases refuse reopening.

The reopen recipe requires the exact dispatcher source binding. This is an **adapter attestation**, not a database check that hosted Edge code is installed. The release sequencer still must capture/verify the deployed function and supply that attestation only after the matching worker is installed. This checkpoint uses a synthetic attestation to test SQL sequencing; it deploys no Edge Function or hosted setting.

The final real-service fixture passes 15 HTTP admission checks and 32 release assertions. A fresh capture precedes each injected failure after files1–7; each failure rolls back the whole group, receipts and controls. The actual controller then keeps all seven files uncommitted on its original owner until one acknowledged COMMIT installs193. Owner loss invalidates a real dump, a completed legacy export retains its path and attempt, all thirteen commands stay closed after commit, and the real member bootstrap works after secure reopening. The ordinary policy fence still does not contain trusted service uploads or previously issued upload URLs; the qualified relation-lock protocol remains necessary.

A separate fresh, network-isolated RAM database restores the existing verified backup and repeats all seven failure rollbacks and the complete owning-transaction group. Its 18 release assertions verify exact abort, committed pause, retired/current ACLs, permanent hook and scheduler. Active and expired-but-unsettled cleanup leases both refuse reopening with SQLSTATE `55000`. A cleared retirement and an unclaimed retry are preserved and permit reopening in rollback-only probes. The fixture never clears a lease or deletes a retirement to make the guard pass.

All **276 original projections / 300,227 rows**, **32 role records**, **22 memberships** and **six sequence states** remain identical after replay and secure reopening. All six unmodified rollback-only SQL suites pass, totaling **204 assertions**: export attempts, artifact retention, session/MFA, private API assurance, flexible calendar and New Trip cover. The 29 archived Storage object policies remain with four new permanent restrictive policies. All 42 Python helper tests pass, including the eight new profile cases.

Independent review identified four edge cases before commit. The final profile rechecks export quiescence both while recording and validating the snapshot; a real second connection committing a queued job after the first check now refuses pause admission while preserving that job. Operator sessions and timestamp fingerprints pin UTC, including a controller that starts in another timezone and discards session state. Unsupported service grant options/grantors are refused before pause commits, so abort never accepts an ACL it cannot reproduce. Refused historical entrypoints preserve an already committed controller and its capture. Targeted native and unit checks cover these corrections, and both the service and archived-data rehearsals are repeated with the final profile.

One first-iteration cleanup test used a nonexistent `attempt` column, yielding `42703` instead of testing the intended refusal. That assertion is explicitly excluded from the earlier native count and its executed recipe is retained privately. The corrected `artifact_attempt` fixtures pass the final native and offline checks, which require the exact expected SQLSTATE. Initial port probing was also denied by the filesystem/network sandbox before service creation; the incomplete task directory was replaced and the scoped fixture started with approved local socket access. Neither issue required a guard or permission relaxation. During the repeat, Docker resource enumeration timed out before an offline target was created. Bounded diagnostics, a pinned API connection and cleanup of the completed task-owned fixtures restored progress; no Docker restart, pruning or resource-allocation change occurred.

The [seven-file evidence](evidence/trek-521/s08c3c1-seven-file-rehearsal.json) binds these scopes and the task-resource cleanup. The backup was read without modification; no hosted service attached to its restored data. External media-byte restoration and complete managed-project recovery remain separate from this database proof.

**Next: S08c3c2–c3.** Qualify the production physical-session adapter, concrete deadlines and canary settling; capture/bind all four Edge preimages/candidates and the Auth policy; verify prior-client and forward-failure behavior; then prepare the exact website/source release. The inactive earlier candidate is not a binding for this expanded release. Hosted acceptance and activation remain pending, with v5.2.2 still deferred.

## S08c3c2a: read-only production transport and complete Edge inputs

The current hosted project is healthy on PostgreSQL17.12 with 186 migration rows through `20261126191518`. Read-only metadata checks find one active export scheduler, no queued/processing or locked export job, no multipart upload and no release window or request hook. These are observations at capture time, not a write pause or authority to reuse this state at rollout.

`psql_channel.py` adds one persistent, noninteractive psql process with exclusive binary pipes. Requests contain an explicit final-reply boundary; private random markers separate batch output from exactly one JSON reply and the final terminator. Earlier JSON and ordinary SELECT output cannot become acknowledgements. The controller/acquisition generators add that boundary as a SQL comment; migration files, server guards and Edge sources remain unchanged. `ON_ERROR_STOP=1`, `ON_ERROR_ROLLBACK=off`, `-X` and refusal of caller-supplied psql meta commands prevent startup scripts or implicit reconnect/retry paths from becoming part of the protocol. This follows [psql's documented batch behavior](https://www.postgresql.org/docs/17/app-psql.html).

One absolute deadline bounds nonblocking stdin writes, incremental stdout/stderr reads and complete frame acceptance. Output and in-memory diagnostics have fixed limits. No file or arbitrary diagnostic sink is written inside that deadline. After JSON decoding, a synchronized final check refuses expiry or cancellation before returning success. Timeout, EOF, malformed frames, overflow, interruption or concurrent use invalidates and reaps the owned process. A missing terminal acknowledgement remains uncertain; no retry or automatic reopening is added.

The direct target fixes project, hostname, port5432, database, login and the approved CA digest. It removes inherited libpq overrides, uses `sslmode=verify-full` and starts in read-only mode. Certificate-chain and hostname checks are distinct, as [PostgreSQL documents](https://www.postgresql.org/docs/17/libpq-ssl.html). The final real hosted run passes 11 checks: verified TLS, exact schema, stable physical backend and read-only transaction, explicit role restoration after `DISCARD ALL`, intermediate-output handling, strict guard refusal, timeout/reaping, and rejection of both a wrong CA and a wrong hostname on the actual target IP.

**Authenticated principal correction:** the existing CLI issues a transient `cli_login_postgres` credential. Its session is nonsuperuser and may explicitly assume `postgres`; it does not authenticate as `postgres`. The historical guard correctly refuses this pair with42501. That guard is unchanged. The credential stays in process memory, and no user password is reset. Credential issuance refreshes the reserved CLI login; it is separate from application schema, data or policy changes. This checkpoint qualifies only the read-only transport, not the writable release profile. The new profile must preserve both identities, explicitly restore role after `DISCARD ALL`, and carry its closed policy through every pause/acquire/probe/migration/commit/reopen guard before local write qualification.

`edge_release_inputs.py` binds all four replacements: approval, private-upload finalization, export download and export dispatch. The private packet preserves complete downloaded source sets and their platform bundle commitments, all eight candidate TypeScript files, function identities/versions, entrypoint, `verify_jwt`, SDK-lock bytes/hash, local imports, seven immutable migration files and the one-field Auth-policy candidate. The first three functions retain JWT verification; the dispatcher retains its existing cron-authenticated configuration. Missing historical helpers, helper drift with an unchanged `index.ts`, extra/missing/duplicate source files, identity/version/JWT drift, computed imports and unsupported entrypoint/import-map/static-file overrides are refused.

An installed-artifact receipt requires a fresh download matching the **whole** candidate file set and the same function identity at a later version. The dispatcher's SQL resume argument remains an index hash for compatibility, but may be supplied only after the complete `index.ts`/`guards.ts`/`cleanup.ts` artifact has passed that comparison. Neither an index hash nor the saved input manifest alone establishes installation. The pinned17-module SDK lock records prior local runtime qualification; this packet does not establish that the hosted builder/runtime has enforced that lock.

The live preimages are rechecked after preparation and remain current. Signup is still disabled and leaked-password checking still off; the prepared Auth patch changes only `password_hibp_enabled` to true and has not been applied. No function is deployed, no API is paused and no application schema/data or Auth policy is changed. Temporary TLS fixture keys are removed and all owned SQL clients are reaped; no Docker resource is created in this checkpoint.

Independent review found and corrected four issues: final acceptance now rechecks deadline/cancellation, diagnostics stay in bounded memory, deployment overrides are rejected/bound, and historical local dependency closure is checked. All66 helper cases pass:15 transport/target cases, nine complete-artifact cases and42 existing recovery/controller cases. The [connection/input evidence](evidence/trek-521/s08c3c2a-connection-and-Edge-inputs.json) distinguishes the final hosted read-only proof, complete input commitments and the still-unqualified writable path.

The publication scan refuses the first local snapshot because its operational transport/evidence includes backend host details. Before any publication, the four new backend-only transport/binding files and tests move into the existing private `scripts/backend` component. The shared reply marker remains public in `scripts/family/channel_protocol.py`, so retained operator recipes keep their public protocol dependency. Public evidence removes project/endpoint values while retaining hashes of the complete private proofs. The component policy receives four exact path/mode/byte/hash entries; scanner rules and mandatory website/API/build roots stay unchanged. A real disposable-Git exporter regression verifies refusal before that scope review and omission only after the exact review, while browser API contracts remain present. No source is published by these checks.

**Next: S08c3c2b.** Implement and qualify the explicit CLI-authenticated schema193 write profile on a synthetic PostgreSQL target, including role drift, post-discard identity, whole-batch deadlines, owner loss and secure reopening. Then complete S08c3c3 prior-client/forward-failure and website/source qualification. No outside-chat setup is currently required; v5.2.2 remains deferred.

## S08c3c2b: explicit CLI operator and bounded seven-file SQL sequence

The seven-file recipes now offer two closed profiles, `direct-postgres-193` and `cli-postgres-193`. Historical five-file recipes and the historical replay wrapper still require the direct managed login. Common immutable-source validation and receipt construction are factored into `migration_parts`; the new release recipes compose their own guards and checked bodies without modifying migration bytes or replacing SQL guard text.

The CLI profile keeps `session_user=cli_login_postgres` and explicitly selects `current_user=postgres` after `DISCARD ALL`, before acquiring the owner transaction. PostgreSQL documents both the [SET ROLE identity rules](https://www.postgresql.org/docs/17/sql-set-role.html) and the [session-state reset performed by DISCARD](https://www.postgresql.org/docs/17/sql-discard.html). The authenticated principal remains visible. The login must be nonsuperuser, NOINHERIT, without database/role creation, replication or RLS-bypass privileges, and have permission to SET the nonsuperuser managed role. Its credential expiry must be finite and in the future; pause admission additionally requires at least 20 minutes remaining.

`window_state.operator_context` binds the selected profile, requested login, observed session/effective identities, role OIDs and complete password-free `pg_roles` metadata, outgoing membership rows, and credential expiry. Every window assertion rechecks the context. Pause, acquisition, capture probes, inline ownership assertions, all seven migration bodies and receipts, explicit commit, post-commit inspection and reopening carry the same profile. A direct-profile session cannot take over a CLI-profile window. Credential renewal or a role/catalog change makes the current window ineligible; no automatic credential replacement, profile substitution or API reopening is introduced.

The explicit `CliReleasePsqlChannel` retains the fixed verified target, CA, database, port and login checks and sanitized libpq environment. Its startup options allow writes but leave role selection to the runner. It uses the existing framed, non-reconnecting transport and one absolute deadline for the whole SQL batch. The controller bounds each request by both its maximum response age and the remaining owner lease. Per-statement SQL timeouts provide a second bound. An expired lease, changed role/owner, SQL failure or uncertain acknowledgement stops the owner and quarantines its capture; no blind retry follows.

Local qualification passes 73 helper cases and 41 real PostgreSQL checks across two sequential synthetic Supabase fixtures. Fifteen real HTTP admission cases are repeated on each fixture. They cover direct-profile refusal, missing/wrong/superuser principals, finite expiry and admission runway, explicit role restoration after DISCARD, bound identity/catalog drift, loss of ownership, rollback after each of the seven exact sources/receipts, a whole-batch timeout after prior DDL, normal explicit commit, and a committed database whose acknowledgement is lost. For the uncertain result, a fresh readback validates the exact193 ledger and paused controls before secure forward reopening. The normal path accepts the complete framed acknowledgement and refuses controller reuse. A CLI abort at186 restores the six original worker ACLs; a completed193 reopen enables nine current commands, leaves four legacy commands retired and retains the permanent session hook.

The dispatcher digest used during this synthetic reopen is a fixture adapter attestation. It does not establish that any hosted Edge function has been installed. Complete installed-artifact comparison, actual runtime/SDK-lock acceptance, the Auth patch, release-wide deployment deadlines and recovery after credential expiry remain prerequisites for hosted rollout. The 20-minute admission margin is an early refusal condition, not a substitute for that release-wide recovery qualification.

The [local CLI-profile evidence](evidence/trek-521/s08c3c2b-CLI-write-profile.json) binds the private proofs and separates local acceptance from the pending hosted sequence. All 12 task-created containers, six RAM volumes, two networks and 35 synthetic dump parts are removed; original Docker resources and the source backup remain intact. No hosted credential is issued, API paused, migration applied, Edge function deployed, Auth policy changed or Cloudflare version activated in this checkpoint.

The component review refreshes exactly the two changed private transport/test hashes among the existing649 exclusions. The other647 rows, mandatory website/API/build roots and scanner rules remain intact. All27 exporter regressions pass. The final corresponding-source check runs against the committed checkpoint; no source is published by this qualification.

Next is **S08c3c2c**: qualify complete Edge/runtime/Auth installation checks and bounded release-wide expiry/recovery behavior. S08c3c3 then qualifies prior-client and forward-failure behavior and the exact website/source candidate. No outside-chat setup is currently required; the deferred upstream target remains v5.2.2.

## S08c3c2c1: explicit expiry recovery and Auth readback contract

`release_recovery.context_receipt` captures a private commitment while the normal CLI profile still validates: nonce, exact186/193 ledger, operator-context digest and recovery generation. The release operator must retain that receipt, stop its capture and close the previous SQL owner before obtaining a renewed CLI credential. The recovery recipe does not issue credentials, change role grants, terminate other sessions, replay migrations or reopen API admissions.

The new credential must satisfy the same finite-expiry and 20-minute admission guard. Recovery takes immediate window and Storage locks, requires full session visibility, and refuses any other CLI connection, prepared transaction or unsettled multipart upload. It validates the saved nonce/context digest and all existing ledger, receipt, scheduler, command-ACL, export-state and Storage-fence controls. Both supported outcomes remain exact:186 permits a new owner/capture or secure abort;193 permits forward inspection and installation acceptance without replaying the migration group.

Only the CLI role's `rolvaliduntil` field may differ between the original and renewed password-free catalogs. The profile, requested/authenticated/effective identities, OIDs, all other role attributes and all captured membership rows must match. PostgreSQL documents credential validity among [ALTER ROLE attributes](https://www.postgresql.org/docs/17/sql-alterrole.html). The SQL records before/after context hashes, generation, schema, timestamp and physical backend identity in a bounded temporary-window log. Preserve that private log with the release dossier before reopening removes the temporary window. Three explicit rebindings are supported per window; stale, repeated, wrong-generation or exhausted requests are refused. Normal runner guards retain their exact context comparison.

A missing recovery acknowledgement remains uncertain. A fresh connection must inspect the ledger, paused controls, context digest and generation/log before deciding what committed. The recipe does not automatically retry. At186 every interrupted owner and capture is discarded; a fresh controller must reacquire locks and recapture. At193 the four Edge replacements, Auth policy and final website acceptance still precede reopening. Credential recovery supplies none of those installation attestations.

The real local rehearsal passes24 PostgreSQL checks and15 HTTP admission cases. It covers active and idle prior CLI sockets, role and membership drift, foreign commitments/nonces, wrong generations, a changed Storage fence, recovery at186 followed by secure abort, a fresh exact seven-file commit, and a lost recovery acknowledgement at193 resolved through readback. Worker execution stays closed until the separately attested synthetic reopen. No hosted credential or policy is touched.

The first rehearsal exposes a psql cleanup race: after an SQL refusal the child can exit between polling and process-group signalling, and the local group signal returns EPERM. `PipeSession.abort` now rechecks/reaps an already exited owned child and closes pipes in `finally`. A still-live signal denial raises an explicit unconfirmed-shutdown failure. Two regressions cover these distinct outcomes. The fixture is returned to its original186 pause through explicit recovery and secure abort, then the entire24-case rehearsal passes after the fix.

`release_auth_policy.py` binds a fresh complete in-memory Auth GET to the exact one-field `password_hibp_enabled=true` outcome. A complete follow-up GET must match the expected configuration hash and field count, keep signup closed and preserve every unrelated policy/opaque secret field. PATCH acknowledgements, partial readbacks, unexpected changes and nonboolean values are refused. Receipts retain hashes rather than configuration values. This validator is locally tested; the hosted Auth transport, PATCH and installed outcome remain pending.

All84 helper cases and27 source-exporter regressions pass. The [recovery evidence](evidence/trek-521/s08c3c2c1-expiry-recovery.json) binds private rehearsal and cleanup proofs. All six task containers, three RAM volumes, one network and eight synthetic dump parts are removed. Original Docker resources and source backups remain intact. Seven migration files and existing Edge, website and build inputs are unchanged. The publication review adds exactly two private Auth-validator paths and refreshes the two changed transport/test hashes; the other647 exclusions, mandatory website material and scanner rules remain intact. The final source check runs against the committed checkpoint without publishing it.

Next is **S08c3c2c2**: qualify the complete Edge module graph/build/runtime, real Auth transport acceptance and bounded release-wide orchestration. The currently pinned CLI exposes no deployment lock flag; actual handling of function-local dependency configuration still needs source/build verification. Supabase's [dependency guidance](https://supabase.com/docs/guides/functions/dependencies) recommends per-function configuration, so the existing qualification lock alone remains insufficient evidence of hosted dependency installation. These gates and S08c3c3 prior-client/forward-failure and exact website/source acceptance remain open. No outside-chat setup is currently required; v5.2.2 stays deferred.

## S08c3c2c2a: self-contained SDK and networkless Edge candidate

The pinned CLI source is under `apps/cli-go`. Review of [function configuration discovery](https://github.com/supabase/cli/blob/v2.109.1/apps/cli-go/internal/functions/deploy/deploy.go), the [Docker bundler](https://github.com/supabase/cli/blob/v2.109.1/apps/cli-go/internal/functions/deploy/bundle.go) and [native bundler](https://github.com/supabase/cli/blob/v2.109.1/apps/cli-go/pkg/function/bundle.go) confirms that function-local Deno configuration is discovered, while neither bundler invocation passes this repository's separate qualification lock. A successful frozen local type/test run therefore does not establish dependency selection during deployment.

`build_edge_sdk.mjs` consumes exactly the17 cached module bodies and redirects pinned by the unchanged lock. Every body is hashed before parsing; missing, changed or symlinked inputs fail. The resolver performs no fetch/install and refuses imports outside that graph and the14 reviewed `node:` runtime builtins. Pinned Node24.22.2/esbuild0.28.1 produce one ESM SDK file, whose reviewed587,207-byte SHA is fixed in the artifact profile. The build records compiler/binary hashes, inputs, external builtins and its existing locked-dependency `equals-negative-zero` diagnostic. Other diagnostics and remaining dynamic imports fail qualification. Supabase's [dependency guidance](https://supabase.com/docs/guides/functions/dependencies) and [Edge dependency guidance](https://supabase.com/docs/guides/security/npm-security) support freezing critical dependency contents rather than relying on live resolution.

`edge_offline_artifact.prepare` creates a fresh private candidate containing four functions and16 files: the eight unchanged canonical TypeScript entrypoints/helpers, four identical SDK bundles and four function-local SDK maps. No canonical function, seven-file migration, website or build input changes. Each map resolves the existing SDK specifier to the local reviewed bundle. The generated config retains JWT verification for approval/finalization/download and the existing cron-authenticated dispatcher setting. The SDK's runtime-provided Node builtins remain an explicit pinned-runtime dependency.

The first local extraction shows that ordinary bundle extraction omits Deno configuration. The candidate now includes only its own `deno.json` as an explicit static file. The pinned [config loader](https://github.com/supabase/cli/blob/v2.109.1/apps/cli-go/pkg/config/config.go) resolves that path relative to `supabase/config.toml`, and the [deployment code](https://github.com/supabase/cli/blob/v2.109.1/apps/cli-go/pkg/function/deploy.go) carries static patterns into the bundle. All four corrected ESZip files extract the full16-file closure; SDK and config bytes remain exact. A fresh local packet check verifies every file, config, source lineage and SDK hash before any future upload. Extra assets, unsafe paths, symlinks, stale/forged manifests and modified maps/SDKs are refused.

The installed-source comparator has a separate closed `offline-sdk-v1` profile. It requires the complete config/SDK/helper set and expected bytes, stable hosted identity, a later version and matching JWT/map settings. The raw-source representation is modeled from the existing hosted source downloads. Local Edge Runtime extraction emits JavaScript from TypeScript; those emitted hashes are recorded separately as an audit artifact. They are not silently normalized or substituted for raw-source hashes. A real fresh hosted source readback is still required before any installation attestation; all four release records are prepared locally with that condition intact. The canonical dispatcher entrypoint hash remains unchanged.

All92 helper cases pass with no skips, including eight new artifact cases, and27 exporter regressions pass. Fresh Deno caches with remote imports and npm disabled resolve only local modules and runtime builtins. Actual cached Edge Runtime1.74.2 builds and boots all four exact ESZip candidates with Docker networking disabled, no published ports, no service credentials and no backend request. Sixteen checks cover build/boot, unauthenticated POST, CORS and method behavior; four extraction checks verify closure. These checks do not qualify authorized SDK calls, Family operations or the hosted runtime. The [offline build evidence](evidence/trek-521/s08c3c2c2a-offline-Edge-build.json) binds the CLI/source, input, artifact, emitted, runtime and cleanup proofs.

The final rehearsal's12 exact task containers are removed; it creates no volumes or networks. Earlier diagnostic containers/networks are also removed, and all original Docker resources and backups remain intact. The component policy adds three exact private builder/artifact paths and refreshes the changed existing binding module; its other650 entries, mandatory website/API/build roots and scanner rules stay intact. The final source check runs against the committed checkpoint without publishing it.

Next is **S08c3c2c2b**: qualify bounded Auth transport, exact offline source-upload/readback and release-wide orchestration. S08c3c3 then covers authenticated/prior-client/forward-failure flows and the exact website/source candidate. No hosted credential, database, Edge, Auth or Cloudflare change occurs in this checkpoint. No outside-chat action is needed; v5.2.2 remains deferred.

## S08c3c2c2b: bounded Auth transport checkpoint

`auth_transport.py` separates a read-only Auth client from an explicit writer that can send only `password_hibp_enabled=true`. Both use the fixed HTTPS Auth configuration route, native certificate verification and a minimal child environment. Credentials pass through private stdin; they are absent from process arguments, environment and files. Redirects, inherited proxy/certificate overrides, user curl configuration and automatic retries are excluded. The transport is qualified with local curl 8.7.1/SecureTransport; its native body limit covers both declared and chunked responses. Another operator toolchain requires separate qualification. Supabase documents the [configuration read](https://supabase.com/docs/reference/api/v1-get-auth-service-config) and [configuration update](https://supabase.com/docs/reference/api/v1-update-auth-service-config) contracts.

Each request has one monotonic acceptance deadline, at most 30 seconds, and a 1 MiB response limit. The deadline is checked before dispatch, after transport completion and after strict JSON decoding. Duplicate keys, nonfinite values, non-object bodies, truncated replies, redirects, non-200 status and unverified TLS fail acceptance. Timeout or failure closes pipes and reaps the owned curl process; cleanup has its separate bounded TERM/KILL waits. An expired launch cannot dispatch credentials, and a late parsed reply cannot become success.

`AuthPolicyCutover` captures the complete configuration, rereads it immediately before mutation and rejects any preimage drift. It records an uncertain phase before the single PATCH attempt. A fresh complete GET must match the existing expected-policy hash and field count, retaining signup closure and every unrelated field. An acknowledgement by itself does not qualify the change. If the request times out, loses its reply or still reads the old state, activation cannot retry; only explicit inspection can resolve the outcome. An already-enabled policy needs no PATCH. The total operation has a fixed budget, rejects a nonfinite initial clock and refuses concurrent activation on the same instance. This is an in-memory component: durable release journaling, restart recovery and database/artifact gates remain the responsibility of the unfinished release sequencer.

The final local TLS suite passes 23 cases using synthetic credentials and loopback listeners. It exercises exact and already-enabled outcomes, preimage/post-change drift, lost acknowledgements, uncommitted and timed-out PATCH results, concurrent activation, trust-chain/hostname failures, malformed/oversized responses and expired launch/decoding budgets. The first expanded run had two fixture mistakes: changing the context on a listening SSL socket, and delaying GET rather than PATCH. A separate wrong-host TLS listener and method-specific delay correct those fixtures before final acceptance. Review also found and fixed the nonfinite initial-clock gap. No hosted writer is exercised by these tests.

Two real read-only hosted GETs through the new reader return the same complete 244-field configuration. Signup remains closed and leaked-password checking remains off. The existing CLI credential and raw responses stay in memory; the private proof stores only hashes, counts and status booleans. This observation is a transport qualification at capture time. It cannot replace a fresh release preimage or establish the outcome of a hosted PATCH.

All 115 release-helper cases and 27 source-exporter regressions pass with no skips. The [Auth transport evidence](evidence/trek-521/s08c3c2c2b-Auth-transport.json) separates local mutation qualification from hosted reads and the remaining installation gates. The private component review adds exactly the two new backend transport/test paths; all 654 prior exclusion rows, required website/API/build material and scanner rules remain unchanged. A final corresponding-source check runs against the committed checkpoint without publishing it.

The local suite removes its TLS certificate/key fixtures and reaps its owned curl processes. No Docker resource is created, and existing Docker resources and backups remain untouched. No hosted credential is issued, Auth setting changed, migration applied, function deployed or Cloudflare version activated. No outside-chat action is needed.

**S08c3c2c2b remains in progress:** exact Edge source-upload/readback and bounded release orchestration are next. Authenticated/prior-client/forward-failure acceptance and the exact website/source release follow in S08c3c3. The deferred upstream target remains v5.2.2.

## S08c3c2c2b: Edge upload and complete source readback checkpoint

The pinned CLI's [deployment implementation](https://github.com/supabase/cli/blob/v2.109.1/apps/cli-go/pkg/function/deploy.go) retries rate-limited uploads and bulk updates. `edge_transport.py` instead sends one bounded request for one of the four reviewed functions, with no bulk update, deletion, redirect or automatic retry. Its explicit writer verifies the entire offline packet immediately before preparing multipart source bytes. The upload selects the exact entrypoint, local import map, sole static config file and JWT setting described by the [CLI metadata type](https://github.com/supabase/cli/blob/v2.109.1/apps/cli-go/pkg/function/api.go). Credentials and source bodies stay in memory and private stdin; arguments, inherited environment and logs contain neither. Supabase documents the [deployment endpoint](https://supabase.com/docs/reference/api/v1-deploy-a-function) and [source retrieval endpoint](https://supabase.com/docs/reference/api/v1-get-a-function-body).

The reader requires a stable metadata/source/metadata window. Each multipart bundle must identify the exact target project, function ID and version. The in-memory parser requires complete boundaries, unambiguous headers, one metadata record and a closed source-file set. It refuses path escape, duplicate canonical files, another function's response and malformed or late content. Function-local relative paths are supported explicitly; no file is extracted to a path supplied by the response. Request acceptance is bounded to 60 seconds, a source response to 8 MiB, an upload to 2 MiB and a per-function cutover to 300 seconds. Owned curl processes are reaped after failures. This remains qualified on the recorded local curl 8.7.1 toolchain.

`EdgeFunctionCutover` compares a complete fresh preimage, records uncertainty before upload, then requires a fresh complete candidate readback at the exact next version. All helpers, config and SDK bytes must match. A deployment acknowledgement alone cannot issue an installation receipt. Lost replies, timeouts, HTTP 429 or an unchanged old deployment permit explicit read inspection only; activation cannot send another upload. Unexpected versions and changed source refuse acceptance. The state and concurrency lock are per in-memory instance; durable journaling and cross-process release recovery remain unfinished.

The hosted wire check finds a real representation gap in the first fixture: bundle metadata has a relative entrypoint and slug-prefixed filenames, while the function metadata has an absolute path. Explicit relative-path support and bundle deployment-ID binding correct this before final qualification. Review also finds a selected-import-map gap: exact config/SDK bytes do not prove that the runtime selects that map. The installed comparator now additionally requires `import_map_path` to select the bound function-local `deno.json`. A wrong selected map leaves the cutover paused for inspection.

The saved input receipts predate the comparator's explicit `import_map` field. All four live identities, versions, bundle commitments, JWT settings and file hashes remain identical; the only comparison difference is the absent local receipt field. A separate hash-bound review refreshes those four receipts with explicit false values already enforced by their source-only profile. The runtime comparator receives no compatibility exception. Fresh capture remains required at rollout.

All 137 helper cases and 27 source-exporter regressions pass without skips, including 21 local TLS cases and a new import-map selector regression. All four functions upload and verify their complete 16-file source/config/SDK set against the synthetic TLS fixture. The final twelve hosted read-only GETs bind four unchanged complete preimages and their bundle identities using the exact final transport. Twenty-three earlier diagnostic GETs resolve the wire and receipt-shape differences; all 35 hosted requests are reads. An automatic approval review refuses a diagnostic that retains binding objects; its replacement writes only an explicit whitelist of hashes, counts, field names and booleans. No raw hosted source response or credential is persisted by these probes.

The [Edge transport evidence](evidence/trek-521/s08c3c2c2b-Edge-transport.json) binds these scopes, source review, receipt-shape review and private proofs. The component policy adds the two new backend transport/test paths and refreshes the two changed comparator/test paths; the other 654 exclusions, mandatory website/API/build material and scanner rules stay intact. A final corresponding-source check runs against the committed checkpoint without publishing it. The suite removes its TLS and generated SDK fixtures, reaps its curl children and creates no Docker resource. Existing Docker resources, frozen artifact files and source backups remain unchanged.

No hosted credential is issued, function deployed, Auth setting changed, migration applied or Cloudflare version activated. Hosted candidate installation and authenticated runtime acceptance remain separate gates. The API operations are not a transaction across four functions, and fresh preimages/readbacks do not supply a conditional deployment lock.

**Next within S08c3c2c2b:** durable release journaling and the bounded database/Edge/Auth sequence, including lost acknowledgements and credential/maintenance expiry recovery. Then S08c3c3 covers authenticated/prior-client/forward-failure flows and the exact website/source release. No outside-chat action is needed; v5.2.2 stays deferred.

## S08c3c2c2b: durable journal and combined sequence checkpoint

`release_journal.py` durably records intent before each external change and the verified capture digest before the database group can commit. Its private directory contains a canonical hash-chained log and a separately synchronized HEAD; both must travel together. Single-link owner-only files, process/thread ownership and path-identity checks prevent accidental concurrent or substituted ownership. Data and head writes use fsync and native FULLFSYNC where available, followed by directory synchronization. Torn records, a stale head, unsettled head publication, changed input commitments or failed durability stop the run without automatic truncation or repair. The chain detects corruption; it does not protect against a local owner rewriting both files. Physical power loss is not tested.

The header binds the exact manifest and nonce to an original fixed budget of at most 600 seconds. Reopening the journal does not reset it. Wall and monotonic checks refuse clock rewind or expired mutation acceptance. Receipts have closed fields containing only commitments, controlled state values and counts; credentials, raw source bodies and arbitrary response data cannot be appended. All failures require fresh external-state validation before another sequence instance can continue. A read-only reconciliation may record a confirmed outcome after expiry, while the expired run remains unable to issue another mutation.

`release_sequence.py` orders nine actions: pause, captured seven-file database group, four exact Edge replacements, the one-field Auth change, acceptance and secure reopening. It syncs an intent before calling an adapter, validates each reply against the bound expected outcome and never replays a pending action on restart. Fresh installed readback may resolve uncertainty; absence or an unknown outcome leaves the run unresolved. Callback acceptance is checked against the remaining total and per-call budgets. Production drivers must also pass those budgets into their actual SQL, HTTP and capture work; the engine cannot cancel an arbitrary blocking Python callback. The driver contract requires real target, lease and installation verification rather than echoing saved attestations.

The final rehearsal uses actual PostgreSQL 17.12, real local Supabase HTTP admission and the qualified loopback TLS transports. The complete 16-file Edge packet is uploaded and verified for all four synthetic functions, and exactly one synthetic Auth PATCH runs. Results are deliberately lost after the native COMMIT acknowledgement but before journal acceptance, after an Edge installation, and after the Auth update. All 19 combined checks pass: journals reopen between drivers, every interruption keeps the API paused, reconciliation uses fresh reads, and none of the nine actions executes twice. The database capture is flushed and its commitment retained before COMMIT. Secure reopen matches a full poststate computed beforehand, including ledger, role context, permanent hook, scheduler and command ACLs. This complements the earlier lower-level lost-COMMIT-acknowledgement proof; it does not replace that distinct case.

All 160 helper cases and 27 source-exporter regressions pass with no skips, including 23 new journal/sequence cases. Separate subprocess tests cover actual process exit after durable intent and ownership refusal by a second process. Fault cases cover failed log/head synchronization, torn state, stale heads, unknown receipt fields, absent outcomes, expired runs, invalid capture, late replies and failed recovery/shutdown. Fifteen real HTTP admission checks pass. After secure reopen, the existing synthetic member session's bootstrap RPC resumes, and all six unchanged rollback-only SQL suites pass 204 assertions.

The first disposable setup has two corrected fixture errors. Its network suffix differs from the existing loopback helper, and one bootstrap is launched prematurely; validation refuses the unfinished fixture. More significantly, copying only config/migrations omits the local PostgreSQL version marker, so the CLI selects 17.6. The calendar test correctly raises the existing timezone-qualification refusal. That fixture is removed. The final setup pins the cached 17.12.0.000 image by marker and exact image identity, checks the unchanged timezone guard before release actions, and repeats the entire combined run and 204 assertions. Neither a production engine nor a database guard is changed to make tests pass.

The [durable sequence evidence](evidence/trek-521/s08c3c2c2b-durable-sequence.json) binds final proofs, recipes, the engine correction and cleanup. The qualified and earlier attempts each remove their six final recorded containers, three bounded RAM volumes, scoped network and synthetic dump-related files. Transient loopback replacements are removed during setup. Local TLS/generated SDK fixtures are removed; all original Docker resources and source backups remain intact. The synthetic capture is test evidence, not a deployable recovery backup.

The publication review adds exactly the three backend-only journal/sequence/test paths. All 658 prior exclusion rows, required website/API/build material and scanner rules remain unchanged. The final corresponding-source check runs against the committed checkpoint without publishing it. No hosted credential is issued, migration applied, data or Auth setting changed, function deployed or Cloudflare version activated.

**S08c3c2c2b remains in progress:** production-target/packet binding, journal-aware CLI credential renewal and actual uncertain-reopen readback still require qualification. These fixtures establish neither hosted candidate installation nor authenticated product-flow acceptance. S08c3c3 then closes the prior-client/forward-failure and exact website/source gates. No outside-chat action is needed, and v5.2.2 remains deferred.

## S08c3c2c2b: explicit journal context renewal and reopening readback

The journal now records an explicit context-rebind intent and its confirmed outcome separately from the nine release actions. Previously accepted pause, database, capture and installation receipts remain immutable. Their contexts are reconstructed at each receipt's position in the log; future database/acceptance receipts use the current confirmed context. Recovery is limited to three generations and the original remaining release budget. A lost rebind reply leaves a durable pending operation that requires fresh readback of the SQL audit and complete guarded state. An absent or unknown result never authorizes another attempt.

At186, context recovery is admitted only before an uncertain database attempt or capture exists. It does not discard an invalid capture, reset pending DDL or silently replay migrations. At193, the accepted migration and capture receipts remain unchanged; only forward verification and controlled reopening continue. The adapter must close prior owners and use the existing strict recovery transaction. Credential issuance is a separate explicit caller action. Once the original600-second budget expires, inspection/readback may continue, while new mutations remain refused.

Post-reopen comparison uses an operator-identity fingerprint that omits only `cli_login_postgres.rolvaliduntil`. Every other role attribute, OID, grant, profile and effective/session identity remains bound, including postgres's own expiry. A fresh real CLI credential guard still runs. The full paused-window context guard remains unchanged; the reduced fingerprint must never replace it. This allows a legitimate credential renewal after a committed reopening with a lost reply to be inspected without issuing reopening again.

The local input binder verifies one exact direct TLS database/Edge/Auth project and rehashes its pinned CA. It requires a clean immutable Git commit, all seven migration hashes, the complete offline candidate/config/SDK, four complete historical function bindings, the full Auth binding and three external evidence-file commitments. Repeating the binding on the committed checkout yields identical results. The binder expressly reports that hashing evidence does not establish acceptance: saved preimages need fresh hosted inspection, and old website/runtime evidence is not current-release product acceptance.

The fresh synthetic native rehearsal passes33 combined checks, including actual expired-credential refusals, rebinds at186 and193, a lost committed rebind result and a lost reopen result followed by another credential renewal. All nine release actions execute once; four loopback TLS deployments and one Auth PATCH occur. Existing member bootstrap resumes after reopening. All204 unchanged SQL assertions,176 helper tests and27 exporter regressions pass without skips. Thirteen additional SQL transform cases confirm that only the CLI expiry is excluded from the identity fingerprint; they use catalog rows through an admin reader, while the combined sequence separately exercises real CLI authentication.

The [context recovery evidence](evidence/trek-521/s08c3c2c2b-CLI-journal-recovery.json) records scopes, fixture corrections, source hashes and cleanup. All six task containers, three bounded RAM volumes, the scoped network and two dump-related files are removed; original resources and source backups remain intact. Publication review adds exactly two backend-only packet/test paths and refreshes four changed operator paths. The657 other exclusion rows, mandatory website/API/build material and scanners remain unchanged.

**Next:** integrate the qualified binder, rebind and uncertain-reopen reader into the production-facing adapter with one carried SQL/HTTP/capture deadline. Then qualify authenticated/prior-client/forward-failure behavior and refresh the exact website/source and recovery packet. S08c3c2c2b remains in progress; these local results do not establish hosted candidate installation. No hosted credential, database migration, application data, Auth policy, Edge deployment or Cloudflare activation changes in this checkpoint. No outside-chat action is required, and v5.2.2 remains deferred.

## S08c3c2c2b: integrated release adapter and durable CLI capture

`release_driver.py` combines exact target/input binding, the strict CLI operator profile, the seven-file owning transaction, four complete Edge replacements, the one-field Auth cutover and explicit journal recovery. Every public operation carries one monotonic deadline through source verification, SQL, HTTP, capture hashing and acceptance. Media-owner SQL is clipped to the same remaining budget; both Management cutovers check that budget before each request. No automatic credential issuance, migration replay, deployment entrypoint, website publication or activation is added.

`release_io.py` captures a real custom-format archive using the reserved CLI login and explicit `pg_dump --role=postgres`. The target remains the exact pinned direct TLS host. Private single-link files, exclusive creation, bounded size/diagnostics, complete child success and `PGDMP` magic are required. Hashing checks identity/size/timestamps while reading under the deadline. Before migrations can commit, a synchronized receipt binds the archive to target, manifest, nonce, size and digest. Missing, changed, noncanonical or quarantined material cannot confirm an uncertain database result. Constructor rejection closes its directory descriptor, and normal error/close paths reap owned children. This does not qualify an OS power-loss supervisor or a deployable recovery generation.

Schema reload can briefly return503/PGRST002 before the installed maintenance hook is callable. The adapter polls only that specific closed availability result, for at most8seconds inside the original operation budget. It requires all three actual503/PT503 outcomes, including after COMMIT. A successful or unknown response stops immediately; an availability error never becomes a maintenance attestation. The role/session/catalog/Storage/drain guards remain unchanged.

The final rehearsal uses a clean detached frozen checkout so delivery-plan edits cannot change its pinned inputs. It executes the actual adapter, binder, capture store, native PostgreSQL17.12, HTTP admission and verified loopback TLS transports. All37 combined checks pass, including47 bounded adapter SQL requests, an actual CLI-role backup, the seven migrations, four complete function uploads, one Auth PATCH, both context rebinds and five deliberately lost results. Each of the nine release actions executes once. The member session resumes after reopening, and all204 unchanged rollback-only SQL assertions pass. All204 helper tests and27 exporter regressions pass without skips; these include12 driver cases,12 capture/I/O cases,25 Auth TLS cases and23 Edge TLS cases.

Earlier attempts are recorded separately and do not count as successful qualification. The immediate post-COMMIT probe exposed schema-cache reload handling; another run correctly refused a source checkout changed during execution. The frozen checkout needed its pinned esbuild/native and TypeScript dependencies in the ignored dependency directory. A redundant fixture-only second CLI settling query timed out during the owning transaction; that transaction aborted and quarantined its capture. The successful fixture uses HTTP-only admission probes while retaining all independent database drain checks. No database guard, migration, scanner or pinned tool version is relaxed to make the run pass.

The [integrated driver evidence](evidence/trek-521/s08c3c2c2b-release-driver.json) binds the frozen commit, scopes, failures, recipes and cleanup. Every attempt removes its own recorded containers, RAM volumes, network and capture files; all original resources and backups remain preserved. Private proofs and the frozen source remain for reproducibility. Publication review adds four backend-only driver/capture/test paths and refreshes five transport/binding paths. The658 other exclusion rows and mandatory website/API/build material remain unchanged. A final website-only corresponding-source check runs on the committed checkpoint without publishing it.

**Next is S08c3c3:** qualify production admission and read-only acceptance adapters, authenticated/prior-client/forward-failure website flows, and the exact website/Worker/source and recovery packet. The callbacks exercised here are bounded synthetic adapters performing real local HTTP/SQL work; they do not establish full product or hosted acceptance. S08c3c2c2b is locally service-tested. Nothing is deployed or changed in hosted Supabase/Cloudflare, no outside-chat action is required, and v5.2.2 remains deferred.

## S08c3c3a: fixed-target admission and live-session readers

`release_admission.py` supplies the concrete bounded HTTP probe missing from the prior adapter. It can issue only the nonmutating bootstrap probe POST, bootstrap GET and Auth-user GET against one canonical project HTTPS origin. Modern publishable/secret keys and an explicitly scoped legacy JWT profile are supported. Credentials stay in private curl stdin, inherited proxy/CA/config overrides are removed, redirects and automatic retries are refused, and a single carried deadline covers all requests and response parsing. Duplicate/nonfinite/oversized JSON, ambiguous token input, wrong project/role, missing session identity and insufficient credential runway fail closed. Unexpected response details are reduced to controlled status values. The deployed profile follows the [API key guidance](https://supabase.com/docs/guides/getting-started/api-keys); unverified JWT claims are routing/input checks, while live Auth and the Family database remain authoritative.

The session reader checks the current authenticated account and existing Family bootstrap. Subject, Family, person link, active membership and assurance must agree, including verified TOTP/aal2 for a reviewer or administrator. User metadata grants no authority. Only commitments are returned, and the observation explicitly reports `full_product_acceptance=false`. It cannot replace the complete product acceptance record. The outer pause step is also corrected: a refused successful/unknown API response is no longer retried by its caller; the journal retains uncertainty until fresh read-only reconciliation proves the pause.

The frozen reader source passes23 verified local TLS contract cases and47 native/service checks through a TLS gateway to actual local GoTrue/PostgREST. The existing seven-file release, capture, four function replacements, Auth PATCH, context renewal and five lost-result cases run with the production probe implementation. Live session checks cover pre-pause/post-migration identity, foreign Family/person expectations, suspended membership, archived person linkage, restoration, a cryptographically invalid signature and an unexpired token whose database session is revoked. All204 unchanged SQL assertions,228 helper tests and27 exporter regressions pass. The gateway adapts only the issuer expectation to the local Auth URL; production retains the exact canonical HTTPS issuer. Modern API keys are exercised natively; the legacy profile is covered by TLS contract cases.

Nine real desktop/phone browser checks also pass with intercepted synthetic API responses. Review found that the phone error injector still targeted an old hotel REST read, so it never failed the current coherent booking snapshot. The fixture now holds the actual snapshot RPC failure until explicit recovery, verifies that request, observes the unavailable state, retries, then requires restored native controls, map and Costs behavior. Its local Vite server allows the exact resolved font-package directories needed by this workspace's package symlinks. Production rendering and permission behavior are unchanged. Full client TypeScript passes with an8GiB Node heap after the default4GiB attempt exhausts memory; the focused browser/config typecheck includes the existing Vite environment declaration and also passes.

The [admission/session evidence](evidence/trek-521/s08c3c3a-admission-session.json) records the separate native and browser source commits, exact scopes and cleanup. The only difference after the frozen native source is three public browser-fixture/config paths. All six task containers, three RAM volumes, network and synthetic capture files are removed; original resources and backups remain preserved. The exact source policy adds two backend-only reader/test paths and refreshes two driver/test paths; its665 other exclusion rows, mandatory website/client/test/build material and scanners remain unchanged.

**Remaining in S08c3c3b:** real MFA and the currently admitted website save/reload flows, authenticated private-file/export Edge runtime, prior clients and forward-failure qualification. S08c3c3c then refreshes the exact website/Worker/source and recovery generation. The nine browser cases do not use the real native backend, and session readiness alone is not full product acceptance. Nothing is deployed or changed in hosted Supabase/Cloudflare; no outside-chat action is required, and v5.2.2 remains deferred.

## S08c3c3b checkpoint: real browser MFA and New Trip save/reload

The production request fence prevented a new reviewer from enrolling the MFA
required to enter the site: both the native Settings setup/enable routes and the
SDK's TOTP enrollment request were outside the admitted set. The primary write
and read profiles now admit those existing setup/enable routes and the exact
`Family Travel` TOTP enrollment payload. Other Auth mutations remain fenced; the
server still decides the current session, assurance and Family permissions.

The phone New Trip form also lacked the dialog role, accessible name and focus
ownership that were enabled only for `wideCreate`. Every New Trip viewport and
step now uses the existing focus scope. The real phone browser flow exercises
that named dialog through all five steps.

The ordinary production-mode App passes **12 desktop/phone checks** against
actual local GoTrue, PostgREST and PostgreSQL17.12 services on schema193. Browser
transport serves the exact generated website bytes and maps only the committed
logical API origin to the fixed loopback API; it fabricates no successful API
responses. The single failure injection aborts the first New Trip response after
the real transaction commits. User retry sends the same operation and obtains
the same receipt. Both viewports retain the description, MXN currency and four
undated numbered days after dashboard reload. Incorrect TOTP and a token retained
after global sign-out are denied.

The existing real-service suites also pass **40 session/MFA checks and 120
trip/planner/task/packing checks**. Their private fixture adapter changes only
the expected disposable project-name prefix to the recorded RAM stack's prefix;
all HTTP/SQL assertions stay identical. **227 focused regressions**, the final
client TypeScript check and the production-mode test build pass. Website-only
source/archive/secret checks pass for implementation `063c6b449`. The 3,487-file
local artifact contains none of the synthetic actor emails or passwords checked
by the fixture verifier. Settled dialog screenshots are retained privately.

All twelve recorded browser actors were retired, then the six test containers,
three bounded RAM volumes and one network were removed. Original Docker
resources and backups remain preserved. The [checkpoint evidence](evidence/trek-521/s08c3c3b-mfa-trip-flows.json)
records the exact scope and source commitments.

**S08c3c3b remains in progress:** qualify authenticated execution of the current
offline Edge artifact, private-file/export flows, prior clients and remaining
forward failures. S08c3c3c then refreshes the exact website/Worker/source and
recovery generation. This local test build is not the final Cloudflare artifact
and does not establish full product acceptance. No hosted database, function,
Auth setting, source publication or Cloudflare activation changed. No
outside-chat action is required; v5.2.2 remains deferred.

## S08c3c3b checkpoint: authenticated current offline Edge artifacts

The four staged functions now run authenticated product checks with their exact
self-contained SDK2.49.1 artifacts. The candidate verifier confirms all eight
canonical TypeScript sources, four SDK copies and four maps are unchanged.
Fresh ESZip artifacts build with Docker networking disabled, then run in cached
Edge Runtime1.74.2 against actual synthetic schema193 GoTrue, PostgREST and Storage
services. A local forwarding proxy changes only the explicitly injected lost
completion response; other API results come from the actual services.

All **49 runtime checks** pass: existing-account approval and exact roster link,
all four upload kinds, pending/registered file access, MIME rejection with byte
retention, export generation/digest/download, loss of a committed completion
response, current-session refusal before privileged work, and expiry retirement
through the Storage API. Approval deliberately links an existing unique roster
person; it does not create or merge traveler identities. New-invitation email
delivery is not qualified here and no external email was sent.

The unchanged broader file suite passes **166 checks**, including gallery and
New Trip cover registries, avatar/list/Journey privacy, archive/restore, export
permissions and signed-URL expiry. Three actual old dispatcher RPC calls return
403/42501 with an unchanged job/object/retirement graph. This qualifies those
retired service contracts, not an entire old website or Edge bundle. The fixture
adapter changes only the expected disposable project-name prefix. All **61
helper/exporter tests** pass without skips, including eight new profile/redirect
cases. The two new qualification paths are reviewed as private backend source;
all669 previous exclusions, mandatory website sources and scanners are preserved.

The [checkpoint evidence](evidence/trek-521/s08c3c3b-current-Edge-runtime.json)
binds source, SDK, artifact and runtime commitments. All16 synthetic users were
retired and their sessions revoked. All15 task containers, three bounded RAM
volumes and the test network are removed; synthetic runtime key files are removed.
Original Docker resources and backups remain preserved. No migration, canonical
handler, SDK bundle or website runtime change was required.

**S08c3c3b remains in progress:** prior website/client and recovery/cold-cache
acceptance, the new-invitation branch using a local mail sink, and remaining
forward failures precede S08c3c3c's exact website/Worker/source/recovery refresh.
Hosted gateway JWT middleware and installation are separate from direct-handler
acceptance. Existing signed Storage URLs remain bearer capabilities until
expiry; revoked callers cannot mint new URLs. Full product acceptance remains
open. No hosted database, function, Auth setting, source publication or Cloudflare
activation changed; no outside-chat action is currently required.

## S08c3c3b checkpoint: password recovery and retained website compatibility

The current primary request fence blocked both native password-recovery routes,
GoTrue's recovery request and the SDK password update. The pre-fix browser build
reproduced two failures: an enumeration-safe success screen without any request
or email, and a valid recovery session whose password update could not dispatch.
The corrected fence admits same-site recovery callbacks and password-only updates
in the primary read/write profiles. Alternate methods, foreign/duplicate callback
parameters, unrelated account attributes and isolated/blocked profiles remain
refused. A TREK query token no longer displays a ready Family reset form when
there is no Supabase session. No schema or Edge function change is required.

The rebuilt production-mode App passes **18 real desktop/phone checks** with
GoTrue, PostgREST and a RAM-only SMTP capture. These cover actual email dispatch,
one-use callbacks, confirmation mismatch, password replacement, refusal of the
previous password, fresh-browser sign-in, exact Person linkage, reload, used-link
refusal and enumeration-safe unknown-account behavior. The local SMTP service
has no relay implementation and accepts only synthetic fixture recipients.
GoTrue's real303 Location is followed as a separate intercepted navigation so a
browser redirect cannot escape the local artifact mapping. No successful Auth or
Data API response is fabricated. External provider delivery remains unqualified.

The exact retained production tree (`2380ecd`, Cloudflare `55b5e0a2`) also passes
**eight** sign-in/linkage and New Trip/reload checks against schema193. All3,469
retained files match the recorded tree digest; no old bytes are rebuilt or
modified. Only the embedded public API key is replaced at the local transport
boundary; local user JWTs remain unchanged. Its existing phone dialog-role defect
is explicitly recorded, and tests use visible controls to qualify database
compatibility. The current candidate already contains that accessibility fix.
These checks do not qualify every previous website mutation or old Edge bundle.

All **195 focused tests**, client TypeScript and targeted lint pass (zero errors;
five existing warnings). The [evidence](evidence/trek-521/s08c3c3b-recovery-prior-client.json)
binds the implementation, real browser cases, artifacts and cleanup. All eight
synthetic users are retired and sessions revoked. Seven task containers, three
RAM volumes and one network are removed, including the mailbox. Seven private
credential/identity files are erased. Original Docker resources/backups remain
preserved; nothing changes in hosted Supabase or Cloudflare.

**S08c3c3b remains in progress:** the new-invitation initial-password flow,
installed-worker/stale-cache behavior and remaining forward-failure acceptance
precede S08c3c3c's exact website/Worker/source/recovery refresh. Full product
acceptance, publication and activation remain pending. No outside-chat action
is required for the next local work; v5.2.2 remains deferred.

## S08c3c3b checkpoint: new invitations and actual worker takeover

New-account approval now executes through the exact offline approval artifact,
real owner MFA, GoTrue, PostgREST and a non-relaying RAM-only SMTP capture.
The **15 original service checks** cover new-user creation and exact roster
linkage, approval replay refusal and denied anonymous/guest/other-Family/stale-MFA
callers. A fresh final synthetic Family adds nine setup checks. Normal submission
limits were preserved when replacement fixtures reached their limit.

The retained pre-fix App opened a valid invitation at the dashboard without an
initial-password form. The new entry routes invitation callbacks before App
imports can capture their initial path and before the SDK consumes the fragment.
The next real browser run exposed a separate race: GoTrue committed the password
update, but initial Family/Person projection loading changed the generic Family
operation context before its response returned, producing a false stale error.
Password recovery now fences the actual Auth user/session/source instead. Family
projection loading and same-session refresh are allowed; account/session/source
replacement and sign-out remain sticky retirement events. Claims are read only
for local continuity; GoTrue remains the signature/authorization authority. Other
Family operations keep their existing scoped context. No migration or canonical
Edge/SDK change is required.

The App passes **14 desktop/phone invitation checks** and **18 existing recovery
regressions**. These include actual one-use mail callbacks, first-password
persistence, fresh password sign-in, exact Family/Person linkage, reload, global
sign-out, forged-fragment refusal and used-link denial. All **310 focused tests**
pass, including fourteen Auth-continuity cases and the existing application,
bootstrap, request-fence and cache regressions. Client TypeScript passes; targeted
lint has zero errors and seven existing warnings.

The **16 installed-worker/transport checks** use the previous exact production
asset tree, its actual generated service worker, and the new production-mode App.
A fixed TLS proxy maps only the committed website/API authorities to loopback;
it never resolves or connects to a remote host. Only its generated public key is
trusted in the test Chrome process, and the private key is removed. The separate
proxy suite passes ten input/foreign-target/offline checks. Service-worker-owned
traffic is covered without Playwright route interception. Old embedded public
transport keys are replaced locally; real user JWTs and service responses remain
unchanged.

The old worker installs, the new worker takes control, and the current entry is
verified before invitation acceptance. Startup retires synthetic former-owner
response caches while preserving public font/map entries. A new invitee sets a
password, reloads under worker control, signs out and opens the offline shell
without recovering the retired session. No private API response enters shared
Cache Storage. Actual hosted SMTP, Access/gateway settings, native WebViews and
the final Cloudflare release remain outside this local qualification.

The [checkpoint evidence](evidence/trek-521/s08c3c3b-invitation-worker-flows.json)
binds source, artifacts, cases and cleanup. All **22** synthetic users are retired
and sessions revoked. Eight task containers, three RAM volumes and one network
are removed, including the mailbox and approval runtime. Eleven private
credential/identity files and the ephemeral TLS key are removed. Original Docker
resources and backups remain preserved. Nothing is published or deployed.

**Next:** finish end-to-end forward-failure acceptance and bind its evidence to
the release. S08c3c3c then refreshes the exact website/Worker/source and recovery
generation. Full product acceptance and hosted rollout remain pending; v5.2.2 is
still deferred. No outside-chat action is currently required.

## S08c3c3b checkpoint: real password-update failure and recovery

The pre-fix App reported a generic failure after GoTrue committed a password
update whose response was lost. Retrying then returned the actual same-password
rejection. A separate real globally revoked session was correctly rejected by
GoTrue; no database authorization change is needed.

The App now distinguishes an unconfirmed network/invalid response from a known
policy rejection. An unknown outcome clears the password inputs and offers a
fresh reset link, without automatic credential replay. A missing, replaced or
server-revoked session removes the form. Known policy rejection retains its
message and allows a different password. Both new strings are present in all
28 login catalogs, with parity and untranslated-debt checks passing.

**Fourteen desktop/phone failure checks** exercise actual GoTrue, PostgREST and
non-relaying RAM-only SMTP. The only injected failures are one committed PUT
response lost, one PUT aborted before forwarding, and one committed response
held until real global session revocation. Fresh sign-ins prove which password
actually persisted. A fresh real mail link completes a confirmed update after
both uncertain outcomes. Actual same-password rejection is distinguishable and
recoverable. Revoked sessions cannot change the password. A delayed real
acknowledgement may truthfully confirm a committed update while its retired
session remains independently refused by the Family bootstrap.

The same production-mode App passes **18 ordinary recovery regressions**.
All **130 focused tests**, client/backend TypeScript, changed-catalog lint and
28-locale parity pass. Client targeted lint has zero errors and 17 warnings.
The committed App input hash matches both browser proofs. The website-only
source scan passes on 16,708 files. No migration, canonical Edge handler or SDK
version changes are required.

The first local run reached the fixture's real one-second resend limit. The
final runner waits before the next explicit request; the limit remains intact.
Two consumed actors were replaced and all **16 total synthetic users** were
retired with sessions revoked. Seven task containers, three bounded RAM volumes
and one network are removed. Five private credential/identity files are erased,
and the RAM mailbox is destroyed. Original Docker resources and backups remain
preserved.

The [checkpoint evidence](evidence/trek-521/s08c3c3b-auth-failure-recovery.json)
binds source, App bytes, controlled status observations and cleanup. Prior
MFA/trip, Edge/file/Storage, invitation, installed-worker and release-driver
proofs retain their individually recorded scopes; their hashes do not turn them
into fresh hosted acceptance. No source is published and nothing is deployed.

**Next:** bind the combined bounded product/failure evidence to the release
driver, then refresh the exact website/Worker/source and recovery generation in
S08c3c3c. Full Family product acceptance and approved hosted rollout remain
pending; v5.2.2 is deferred. No outside-chat action is currently needed.

## S08c3c3b completion: qualified product evidence and live release reader

The real release packet now binds the five reviewed MFA/trip, authenticated
Edge/file/Storage, recovery/prior-client, invitation/worker and Auth-failure
checkpoints. Their complete hashes are fixed for the admitted schema193 release
profile. The binder also compares the current tracked App inputs, all 3,487
retained production-mode website files, and the complete four-function offline
Edge packet against the qualified artifacts. Changed source, proof or artifact
bytes cannot reuse a historical test count. This profile qualifies currently
admitted operations; it does not enable every Family feature.

`QualifiedProductReader` connects that qualification to the existing driver.
Construction makes no request. Each invocation verifies the exact external
runtime receipt, current source/artifacts and fixed target, performs the existing
two read-only live Auth/Family requests, then rechecks the commitments and target.
One carried deadline covers the work. A good session cannot substitute for
product proofs, and good product proofs cannot substitute for a live session.
The driver still independently checks the installed database/Edge/Auth state and
maintenance window. No new schema, service or mutation endpoint is introduced.

The operator prepares the qualification from a clean pinned source checkout and
writes its canonical JSON to a new external regular file. That file is the
`runtime` evidence supplied to `input_binding`; its exact byte digest becomes the
driver manifest's `runtime_acceptance_sha256`. Construct the product reader with
the same source, target, website/Edge artifacts, receipt, digest and concrete
`ProbeClient`, plus the expected Family/person. Supply it as the driver's
`acceptance` adapter. Refresh the receipt and all three evidence bindings for the
final release generation; earlier digests are not current installation receipts.

**Eight actual-service checks** pass using the complete binder and real local
GoTrue/PostgREST behind a fixed TLS gateway. The driver accepts the qualified
bytes and current session, rejects modified evidence before HTTP, reproduces the
same input binding after restoration, then rejects that account after actual
global sign-out. The adapter issues only the two fixed GETs. Actual service
responses are not fabricated. The loopback fixture adapts only issuer/key
routing, uses a synthetic project/Auth binding and archived function preimages,
and executes no migration/capture/deployment action. The combined bind/read takes
less than its existing operation budget.

All **116 packet/TLS/driver/sequence/exporter tests** pass without skips,
including fourteen new cases. The source-only binder also succeeds against the
retained real website and Edge artifacts. The private-component review refreshes
four exact operator/test entries, preserving the other 667 entries and all
mandatory website material. The initial source scan correctly refused a stale
aggregate exclusion digest; the corrected digest validates the same 671 rows
without changing any publisher rule. The corrected-source scan is clean.

The [completion evidence](evidence/trek-521/s08c3c3b-qualified-product-binding.json)
records source, artifacts, cases, scoped limitations and cleanup. A detached
native-only checkout preserves the exact source tested; only the source-policy
digest metadata changed afterward, with identical operator/App/Edge inputs.
All six task containers, three RAM volumes and one network are removed. The
single synthetic user is retired, all sessions revoked, and its credentials and
ephemeral TLS key/certificate erased. The TLS gateway is stopped. Original Docker
resources and backups remain preserved.

**S08c3c3b's local admitted-profile qualification is complete.** Next is
S08c3c3c: refresh the exact production website/Worker/source and recovery
generation, including fresh complete hosted function preimages and Auth policy.
Final environment, gateway, staging/hosted acceptance and approved activation
remain separate. No source is published, no hosted service is changed, and no
outside-chat action is currently required. v5.2.2 stays deferred.

## S08c3c3c: exact release, inactive Worker and fresh recovery generation

The refreshed candidate is `family-2026.11.29.1-rc.1`, built from clean source
`8950f6401cf0591ab9b8552628d112dfcace7236`. Its exact 3,798-file production
artifact uses the primary production writer profile and MapLibre-only build.
A fresh source export, locked dependency install, production build, source/dist
scans and four unchanged desktop/phone header/decoder/Blob-worker/print-frame
checks pass. These four cases intercept service calls and are not new live
Family product tests.

Cloudflare version `0dcbdae4-3536-4a40-ae03-eaa57be6e41a` is uploaded **inactive**.
The old and new preview entries require Access; a fresh Chrome context observes
the new preview's 302 Access redirect. Production remains on
`55b5e0a2-4d51-40cb-b6c7-e6d128344a3e`. The version-bound source companion,
`source-20261129-8950f64`, retains the exact same source/omission manifests as the
fresh build, with all 671 existing private-component exclusions unchanged. It
is prepared and scanned, not published.

Fresh hosted reads confirm PostgreSQL17.12, the 186-row migration baseline
through `20261126191518`, no release window/request hook, no queued exports or
multipart uploads, and the sole organization owner's enabled MFA. The complete
244-field Auth policy agrees across two GETs; signup stays closed and the
prepared one-field HIBP enablement remains unapplied. The public production key
still matches. Fresh list/download records bind all four original function
identities, versions, source files and JWT settings to the unchanged complete
16-file candidate packet. A final inventory confirms all twelve deployed
functions and the migration baseline are unchanged.

The new independent generation `pre-security-cutover-20261129` captures database
and Storage metadata from one read-only snapshot. All **77,040 media objects**
are reused from the verified previous generation, with zero new media transfer.
A separate verifier invocation re-reads database/source commitments and every
stored media SHA-256. Previous generations and original backup tooling remain
intact. Documented CLI-managed temporary database credentials are used only in
memory; no existing account password is reset or saved.

A new network-isolated, bounded-RAM PostgreSQL target restores the fresh archive.
All **18 seven-file checks** and **204 unchanged SQL assertions** pass, including
rollback of the entire group after a failure at every migration position and
secure reopening. All **276 original projections / 300,362 rows**, **32 role
records**, **22 memberships** and **six sequence states** are preserved. The
comparison uses this generation's exact projection multiset, rather than the
previous generation's row count. The temporary target and decoded plaintext SQL
are removed; no persistent Docker volume, disk resize or prune is performed.

The [refresh evidence](evidence/trek-521/s08c3c3c-exact-release-refresh.json)
binds these outcomes. A clean detached checkout preserves the actual built
source. The three external website/runtime/recovery commitments and current
four-function/full-Auth bindings produce identical input commitments when
repeated. Runtime qualification retains its earlier local real-service fixture
scope; it does not turn the new exact production artifact into a newly completed
live-product test. No release journal is created or release action executed.

The prepared packet contains the exact seven unchanged forward migrations,
four complete Edge replacements and one Auth-policy field. Before cutover it
still requires fresh target/preimage/Auth/admission/drain checks under the
qualified bounded release sequence. Source publication must precede production
website activation. Preserved preimages do not authorize an automatic downgrade
of security fences, database schema or worker permissions.

**Next is S08d:** guarded hosted installation and acceptance, exact release
approvals, source publication and activation with smoke checks. Full hosted
runtime/gateway/environment acceptance and later full Family feature work remain
separate. This checkpoint changes only the inactive Cloudflare candidate and
creates the new local recovery generation; production database, Auth policy,
Edge Functions and active website stay at their recorded baseline. No
outside-chat action is currently required; v5.2.2 remains deferred.


## S08d: exact staged website against the live baseline and credential admission

The exact inactive `8950f6401` website artifact passed desktop and phone trip
flows against hosted Supabase schema186 in the same previously approved private
QA Family. Tests covered lost-response submission retry, undated seven-day MXN
planning, Markdown/color notes, a native activity, content-preserving copying,
calendar assignment preserving linked identities, and cold reloads. Exact files
were served through local browser routing at the logical production origin;
this is not an authenticated browser visit through the remote Access preview.
The concrete release reader separately passed actual hosted Auth-user and Family
bootstrap reads with a current verified QA session. It remains a scoped session
and artifact observation, not schema193 or full Family product acceptance.

Two initial planner-menu attempts stopped after a sidebar scroll dismissed the
fixed menu. An instrumented ordinary-click check reached the note dialog. The
complete successful rerun waits for entrance animations and pending native scroll
events before opening that menu; no forced clicks, application changes or artifact
substitutions were used. All private browser contexts closed. The QA account was
globally signed out, its test password rotated and account disabled; independent
readback confirmed zero sessions. Only synthetic QA account/fixture activity
occurred. Real Family data and public website traffic were not changed.

The concrete driver's initial read-only checkpoint refused before any release
step, with SQLSTATE42501. Direct role inspection confirms the expected non-superuser
CLI login, explicit delegation to postgres and finite expiry. A separately issued
fresh credential had299 seconds remaining; the existing admission guard requires
more than1200 seconds. Subsequent separate read-only checks confirmed all four
complete Edge preimages and the full Auth policy still match the reviewed packet.
This is a live credential-lifetime incompatibility, not evidence that the guarded
production installation has passed. No journal, API pause, migration commit, Edge
replacement, Auth configuration patch, source publication or activation occurred.

The documented [CLI login-role endpoint](https://supabase.com/docs/reference/api/v1-create-login-role)
accepts a `read_only` flag and returns `ttl_seconds`; its published request does
not provide a TTL override. Do not assume a longer password can be requested,
modify a provider-managed role expiry, or renew credentials silently in a paused
window. **S08d1 takes precedence:** locally qualify a credential/release-window
strategy compatible with the real provider lifetime while retaining the live
identity/expiry guards, original single carried deadline, durable capture, atomic
seven-file group and explicit forward-recovery requirements. The current
twenty-minute guard is unchanged. No outside-chat action is currently needed.

Production remains Worker `55b5e0a2` and schema186. The candidate `0dcbdae4`
and its `source-20261129-8950f64` companion remain inactive/unpublished.
See `evidence/trek-521/s08d-live-candidate-readiness.json` for scoped proof.


## S08d1: provider-compatible short credential window

Operator source `93e760a42` adds an explicit180-second release mode, with a
240-second credential-admission minimum. The existing600-second mode retains
its twenty-minute guard. The original durable journal duration is checked before
execution, checkpointing, explicit rebind and read-only reconciliation: the
per-operation timeout cap is not proof of a short overall window. Passing a
600-second journal to the short driver fails before input binding, pause intent,
SQL or HTTP. The existing120-second I/O cap and the journal's decreasing original
deadline remain unchanged. Credentials are never issued/renewed by the runner,
and no provider-managed role expiry is extended.

Initial admission and explicit rebind require four minutes of live credential
runway, including a minute beyond the maximum three-minute release window.
All finite-expiry, authenticated/effective role, delegation and privilege checks
remain. Paused contexts still pin the complete role expiry. Completed-reopen
inspection in short mode checks the live unexpired identity rather than requiring
time to begin a second release; the complete expected poststate check remains.

All138 focused driver/sequence/recipe/recovery/admission/packet/exporter tests
pass with no skips in the final selection. A clean-source local qualification
ran all nine actual adapter steps with300-second synthetic CLI credentials and
a180-second journal in24.505 seconds. Its40 checks include actual SQLSTATE42501
refusal of insufficient runway, durable custom archive capture, the atomic
seven-file group, real local HTTP pause canaries, four loopback-TLS Edge
replacements, the one-field Auth contract, explicit expiry recovery, all five
injected lost results and protected reopening. No committed mutation was
repeated, and recovery retained the original journal header/deadline. All204
unchanged SQL assertions passed after reopening, with test fixtures rolled back.
This timing is a local fixture observation, not a hosted runtime guarantee.

An initial attempt used an older private test fixture with an extra wait for
all authenticator transactions. It stopped before the migration transaction
committed; independent readback found schema186 and no owned SQL clients. The
rerun used the already-qualified admission fixture, without changing application
or release code to accommodate it. Both attempts' nonce-owned test containers,
RAM volumes and networks were removed; every original Docker resource remains.

The new actual operator also passed a fresh complete **read-only** hosted
checkpoint on a299-second CLI credential: source/input commitment, direct TLS
role/expiry guard, baseline schema186, all four complete Edge preimages and the
full Auth-policy hash. Its packet was explicitly rebound as operator-only
qualification; it is not the final production packet. No hosted journal, pause,
migration, Edge replacement, Auth patch, source publication or activation ran.
The previously retired QA account was not reactivated for this chunk.

**The credential-lifetime blocker is resolved for this qualified mode.** Refresh
the exact release/source/recovery bindings before hosted installation and final
acceptance. Keep the older8950f6401/0dcbdae4 website's scope separate from this
operator qualification. Existing private exclusions remain671, with only the
three changed preexisting exclusion hashes refreshed; no new exclusions were
added and application, migration and Edge runtime sources are unchanged.
See `evidence/trek-521/s08d1-short-credential-window.json`.

## S08d2: actual capture capacity and exact production candidate

The S08d1 three-minute fixture result was insufficient for the live data volume.
A real full archive took about160 seconds, exceeding the old capture action
allowance. Source `847f21fa0` therefore qualifies a separate explicit managed
profile: original journal600 seconds, database capture/action240 seconds,
standard CLI credential lifetime300 seconds and admission/rebind runway240
seconds. Default120-second I/O bounds and ordinary SQL/request30-second bounds
remain. No provider-managed expiry is extended and no credential is renewed
implicitly.

Phase one must call `ReleaseSequence.execute(driver, stop_after="database")`.
It returns after durable acceptance of the atomic seven-file commit and closes
the old driver/owner, retaining API maintenance admission. The caller explicitly
obtains a new standard CLI credential and calls `ReleaseSequence.rebind` in the
**same original journal** at schema193. Construct the drivers with
`maximum_release_seconds=600, credential_lifetime_seconds=300`. Rebind closes its
driver; use the same newly issued credential in a fresh driver for continuation.
The driver refuses Edge/Auth continuation without the recorded schema193
handoff. Neither opening the journal nor renewing the credential extends its
original deadline or discards a capture, uncertain intent or accepted receipt.
An uncertain result still requires read-only reconciliation; never replay it.
After a193 commit, use the qualified forward recovery/reopen path; the186 abort
procedure is refused. A timed-out or uncertain cutover remains closed pending
explicit recovery, rather than reopening on incomplete checks.

All155 focused tests pass with no skips. The real-adapter slow-capture fixture
passes40 native/service checks with an actual125-second dumper delay, explicit
expiry and lost database-result recovery in149.510 seconds. A separate normal
commit fixture passes39 checks in25.007 seconds, including phase-one owner
shutdown, closed admission and explicit fresh-credential handoff. Each passes204
post-reopen SQL assertions. These are local service/TLS tests, not hosted schema193
acceptance. The actual live read-only full-capture capacity check independently
produced and decoded a33,407,230-byte archive in129.873 seconds, inside240 seconds.
It did not pause the API or create a release journal; the archive and receipt
were removed and cannot be reused as the frozen cutover capture.

Fresh independent generation `pre-security-cutover-20261129-2` rehashes77,040
media objects/30,091,759,257 bytes. Its database archive cold-restores and passes18
seven-file rollback/reopen checks and204 SQL assertions. All276 projections and
300,490 original rows,186 ledger rows,32 roles,22 memberships and6 sequence states
are preserved. This verifies database restoration and the media bytes on disk;
it does not claim a full remote media restore. All task RAM fixtures and decoded
plaintext SQL were removed; retained Docker resources and older backups remain.

The clean source/export/npm-ci build produces3,798 website files. Four unchanged
desktop/phone artifact checks cover headers, decoder/worker, image preview and
print frame with service traffic intercepted. The UUID-bound corresponding
source retains18,892 files and671 reviewed private exclusions. Seven existing
exclusion rows have both byte counts and hashes refreshed; no paths were added.
The version-bound export matches the actual build's source/exclusion manifests
and passes scans. A fresh Chrome context receives the expected302 Cloudflare
Access challenge without personal cookies. The exact prepared packet, rather
than an operator-only rebinding, passes a fresh live read-only checkpoint:
schema186, all four complete Edge preimages, the complete Auth policy, direct
TLS/identity guards and a299-second credential. All12 hosted function identities,
versions, bundles and JWT flags remain unchanged.

### Exact batch ready for production review

- Website source: `847f21fa0cc95b3c9d33df2495f193908413aa87`.
- Release: `family-2026.11.29.2-rc.1`.
- Inactive Worker: `0aa61189-66e3-4efe-a144-80edab6e865d`.
- Corresponding-source tag: `source-20261129-847f21f`; prepared, not published.
- Prepared-input SHA256:
  `43a7fda4a5adfa659e2b65e4da81332d3433298e181677617dd4ff767a3461cc`.
- Execution-profile SHA256:
  `4009c69e72310ba9661432d6df99ac94a8684aa09469f7c1b1f2697201318257`.
- Current public Worker: `55b5e0a2-4d51-40cb-b6c7-e6d128344a3e`; schema186.

Apply these seven immutable migrations together in the qualified owning
transaction, taking the ledger from186 to193:

1. `20261127043658_family_security_session_and_profile_boundary.sql`
2. `20261127053613_family_private_api_assurance.sql`
3. `20261127062547_family_invitation_request_boundary.sql`
4. `20261127064913_family_trip_file_read_boundary.sql`
5. `20261127071209_family_registered_image_boundary.sql`
6. `20261128223911_family_export_attempt_fencing.sql`
7. `20261128230529_family_export_artifact_retention.sql`

Replace the four completely bound Edge artifacts: `approve-access-request`,
`finalize-private-upload`, `get-family-export-download` and
`dispatch-family-exports`. Retain JWT verification on the first three and the
dispatcher's reviewed service-only contract. Preserve all other functions.
Patch exactly `password_hibp_enabled: true` in Auth; signup stays closed and the
complete expected-policy hash checks every unrelated field. This batch tightens
session/profile/invitation/file boundaries and corrects export attempt/retention
behavior. It does not enable all remaining gated Family functionality.

At cutover, refresh external state and the same already-approved synthetic QA
account/session, establish bounded maintenance admission, capture frozen state,
apply the seven-file transaction, perform the explicit credential handoff,
install/read back the four artifacts and one-field Auth change, then pass fresh
paused acceptance before guarded reopening. Publish the reviewed actual-version
source before website activation. Finish with scoped desktop/phone production
smoke checks, global QA sign-out/retirement and independent readback. Source
publication and activation remain unexecuted. Existing exact approvals for older
versions do not identify this new database/Auth/Edge/source/Worker batch; present
this concrete batch for the established production review. No outside-chat
action is currently required.

See `evidence/trek-521/s08d2-exact-managed-release.json`. S08 stays in progress
until hosted installation, final acceptance and activation checks complete.
The older S08d1 proof retains its historical small-fixture scope; this phased
profile supersedes it for the production capture. Full Family feature work
remains separate and TREK v5.2.2 stays deferred.

### Production launch approval review

The owner continuation was presented as authorization for the exact batch above.
Automatic approval review rejected the production command **before process
launch**, stating that the seven migrations, four Edge replacements, Auth change
and maintenance downtime need explicit approval for this batch. No indirect or
repeated execution was attempted. No journal, capture, pause or QA reactivation
ran. Independent read-only SQL confirms schema186, no maintenance window and
the synthetic QA account still disabled with zero sessions. The prepared source,
UUID-bound artifact, phased operator and existing QA browser recipe remain ready.
Obtain explicit approval in chat for the exact batch above; no dashboard action
is required. Refresh live external-state checks again before execution.

### Website refresh required after expense-cache review

B01b expense tracing reproduced a separate client issue after exact S08d2
staging: a pending settlement response could write through the dynamic database
proxy into a newly selected account, or a network failure could read that next
account's cache. Three targeted cases failed before the fix. The repository now
uses the original scoped read session and guarded database for response,
publication and fallback. Four isolation/refusal cases and the full 92-test
focused expense selection pass locally; this is not hosted browser acceptance.

The immutable `847f21fa0` / `0aa61189` website package does not contain this fix.
Its recorded preflight remains historical evidence. Preserve the staged bytes,
but do not activate that website candidate as the completed release: build and
qualify a replacement, bind its exact source and Worker artifact, refresh the
combined release review, and complete the already-required production approval
before deployment. The seven database files and four Edge replacements have
not changed, and no production action was executed during this local fix.

The reviewed contracts, regression hashes and exact local fix are recorded in
`baseline-workflow-traces.json` under `expense-ledger` and `local_runtime_fixes`.
Expense write qualification remains separate: atomic header/share/payer saves,
receipt associations, supported payment fields, FX provenance and signed amount
semantics are still required before lifting their existing write holds.

### S08d3 replacement website built and checked locally

The clean `a6cc9ede8e3977cbd2c40ea44db0d91cc068a5a2` candidate builds as
`family-2026.11.29.3-rc.1` from the reviewed website export with a fresh locked
dependency installation. Source/dist scans and the MapLibre-only build check
pass. The 3,798-file asset manifest has SHA256
`3349fdf184805d8f90c791283a4a05e306f9303b2a5ab1065a3a0ba71fb4851f`.
The exported expense repository matches the pinned fix source byte for byte.

Eight exact-artifact desktop/phone checks pass: Cloudflare headers/descriptor,
HEIC decoding with worker/print rendering, sign-in, and signed-out routing.
The local Cloudflare dry run also passes. These checks do not exercise
authenticated trip/financial flows or hosted services. The original frozen
`847f21fa0` tree stays clean; no source was published or Worker uploaded.

The tracked App input digest changed from the historical qualified build to
`39a69a5c02d5dd74ae6ae5e06215275c5fd52c8320b53cb980d79767c073a71d`.
The two changed inputs are the settlement repository and its new regression
fixture. Database and Edge release source files are unchanged. The existing
product-qualification guard correctly refuses the old input digest; neither
the guard nor its historical proof files were relaxed or rewritten.

Next, repeat admitted-profile local real-service failure/recovery acceptance
for these current App inputs and bind the new proof. Then prepare the exact
inactive Worker/source companion and refreshed combined release review.
`source-20261129-a6cc9ed` is currently a check-only unbound export, not a
published or Worker-bound source offer. Hosted acceptance and explicit
exact-batch production approval remain required. See
`evidence/trek-521/s08d3-website-cache-refresh.json` for the local build, browser,
source and input-delta commitments. No outside-chat action is needed now.

### S08d4 current App authentication requalified locally

The current App digest
`39a69a5c02d5dd74ae6ae5e06215275c5fd52c8320b53cb980d79767c073a71d`
passes fourteen failure/recovery and eighteen ordinary password-recovery browser
checks across desktop and phone. The unchanged repository runners build the
actual production-mode application and use real disposable schema193
GoTrue/PostgREST services. The fresh fixture starts with no users, Family data or
media, imports no backup, and captures synthetic email only in non-relaying RAM.
Only documented transport failures are injected; successful API responses come
from the actual services. Both reports have zero diagnostics.

This refresh covers lost and aborted update acknowledgements, known policy
rejection, revoked sessions, late acknowledgements, fresh one-use recovery
links, persisted password updates and sign-in/reload with the expected Family
person. All twelve synthetic users were disabled after session revocation.
Seven task containers, three RAM volumes, the task network, RAM mailbox,
credential files and generated service workspace were removed. Original Docker
resources and source data remain preserved; no hosted state changed.

The new immutable `s08d4-auth-product-refresh.json` is now a required SHA256-pinned
receipt in `release_packet.py`. All five historical receipts remain unchanged
and mandatory, including the earlier failure/recovery receipt. Qualification
binds current App inputs and the fresh synthetic browser artifact, and still
verifies the unchanged four-function Edge artifact against its prior runtime
receipt. Missing, changed or linked receipts, historical App/artifact reuse and
Edge/source drift are refused. All 53 release-packet, driver and Edge-input
contract tests pass with the pinned offline SDK fixture; none were skipped.

The 3,484-file synthetic-key browser build is separate from S08d3's 3,798-file
website export. Shared App input bytes connect these checks, but they do not
establish acceptance of the final Worker artifact, installed service worker,
hosted mail/Access, native client or every Family workflow. Earlier trip/MFA,
file, invitation and Edge results retain their original recorded scopes; their
test counts are not new executions in this refresh.

Next, bind the replacement source and actual inactive Worker artifact, refresh
the combined release review and obtain the required exact-batch production
approval before hosted rollout. The earlier automatic approval rejection still
holds production migrations, four Edge replacements, the Auth policy change and
maintenance window. No retry, source publication or website activation occurred.
No outside-chat action is needed for continued local preparation.

The pure product-qualification check also passes against clean commit
`28dd97c7f7e4a76434d4ff827d3ed9cc55c99506`, the actual browser asset tree and
the unchanged offline Edge packet; no mocked qualification inputs are used in
that check. Source export then correctly refused stale hashes for the two
changed `scripts/backend/release_packet` implementation/test files. Their exact
bytes and modes were reviewed and only those two exclusion rows were refreshed.
All 671 paths, modes, reasons and required website build roots remain unchanged.
The exclusion digest is now
`6d83fad03ea432b6fa9abb9b096cd8467cc4319c90b2ffcb51b7399bb893707a`.
All 27 source exporter/publisher contract tests pass using disposable local Git
fixtures. The publication gate stays strict and no real remote was pushed.

### S08d5 replacement version and source bound for production review

The release candidate is now `family-2026.11.29.4-rc.1`, built from clean frozen
commit `7fabee12e004da933bd7d82f8abdc4546276171d`. A fresh website-only export,
locked `npm ci`, production-profile build, source/dist scans and MapLibre-only
check pass. Its 3,798-file asset manifest has SHA256
`f869cd9b8468b5a7e809b81c9afc75b55b8179516aec2180961e694fa56be94b`.
All eight exact-artifact local desktop/phone checks pass without failures or
skips. The previous S08d4 authentication qualification remains valid for the
unchanged App digest; its 32 checks were not rerun or recounted in this batch.

Cloudflare version `8f5f3438-696d-4e1b-a230-c69c30a8bccd` is uploaded **inactive**.
Readback verifies the complete asset header rules, static-only bindings and
compatibility date. Its preview presents the existing Access sign-in challenge.
The active deployment and route configuration remain unchanged, with live
traffic still assigned entirely to `55b5e0a2-4d51-40cb-b6c7-e6d128344a3e`.

The corresponding website source package `source-20261129-7fabee1` is bound to
that actual Worker UUID. It retains 18,899 files and the same 671 private
exclusion paths. Both the retained manifest and exclusion manifest match the
fresh source used for this build; the bound archive passes both source scans.
Its retained manifest SHA256 is
`a652ea1db5867988bb41b0d138adb648909419f12ad73d54b29477591a98004a`.
The source is prepared locally and remains unpublished.

The exact combined packet commits the replacement website/source, six audited
product receipts, seven migration files, four complete offline Edge artifacts,
Auth policy and recovery/execution evidence. Repeated binding returns SHA256
`3414df67923356a05cb16dfc40d59cd05ccc490a7d458a4e12c7f7eff8ef2d11`.
The concrete release driver's fresh read-only checkpoint passes against hosted
schema186, all four existing Edge preimages and the complete expected Auth
policy. It creates no journal or maintenance window and applies no changes.
The exact replacement operator and browser recipe are prepared and syntax
checked; they have not been executed and the QA account was not reactivated.

All 500 other reviewed backend, migration and release files match the earlier
qualified source byte for byte. Only the release-packet qualifier and its tests
changed to require S08d4. Earlier native timing/rollback and recovery receipts
retain their original source and scope, with explicit source-continuity hashes;
this batch does not claim another restore, frozen capture or native rehearsal.
The reviewed external capture destination is available. Fresh state capture and
all target/preimage/session checks remain mandatory during approved cutover.

This candidate supersedes the old `0aa61189` website stage, which lacks the
settlement-cache fix. The required production approval now identifies:

- The same seven reviewed migrations, atomically moving schema186 to193.
- The same four Edge replacements: `approve-access-request`,
  `finalize-private-upload`, `get-family-export-download` and
  `dispatch-family-exports`.
- The single Auth change `password_hibp_enabled: true` and the qualified bounded
  maintenance/capture window with explicit post-database credential handoff.
- Publishing `source-20261129-7fabee1` before activating Worker
  `8f5f3438-696d-4e1b-a230-c69c30a8bccd`, after the database/Edge/Auth and hosted
  acceptance checks pass, followed by scoped live smoke checks and QA retirement.

Automatic approval review previously rejected the earlier production command
before launch because generic continuation did not explicitly authorize that
batch. No cutover retry or indirect execution was attempted here. Exact approval
for this replacement is still needed in chat; no dashboard action is required.
See `evidence/trek-521/s08d5-replacement-exact-binding.json`. Remaining gated
Family workflows and TREK v5.2.2 are separate unfinished work.
