# B03d4a — Storage policy boundary before cleanup admission

This candidate extends Files cleanup qualification after the accepted mobile Upload release. The production website remains Cloudflare version `ba5c7ff6-f8fc-4c84-80db-bc089252b814`, source `source-20261204-7d16dcb`, schema249 and cleanup worker5. The new migration is not deployed. Cleanup recovery, cleanup cron and retention expiration remain closed.

## Current provider contract

Supabase's [Object Versioning documentation](https://supabase.com/docs/guides/storage/buckets/object-versioning) distinguishes never-enabled `DISABLED` from `ENABLED` and `SUSPENDED`. A delete in a versioned bucket can create a delete marker while preserving prior versions. Versioning cannot return to `DISABLED` through the supported API. The [deletion guide](https://supabase.com/docs/guides/storage/management/delete-objects) continues to require Storage API deletion rather than deleting `storage.objects` rows.

The live read-only inspection finds both `family` and `trip-files` private, versioning `DISABLED`, lifecycle configuration null, cleanup cron paused, recovery/expiration grants closed and no pending or armed jobs. All 11,544 existing cleanup jobs are complete. This is a timestamped observation, not admission to dispatch. No Family paths, media, credentials or identities are included in the aggregate inspection.

The current completion function already refuses completion while any Storage registration at the path remains. That barrier is preserved. This candidate adds an explicit compatibility boundary rather than treating a logical `not_found` response as qualification for permanent reclamation under a different provider policy.

## Candidate design

`20261205172051_family_cleanup_storage_policy_guard.sql` adds one private `SECURITY INVOKER` predicate. It reads each bucket by its primary key and requires private visibility, explicit `DISABLED` versioning and a present, null lifecycle field. Missing buckets, missing fields, unknown status, suspended versioning and any lifecycle configuration are unqualified. The migration does not alter provider-owned tables, bucket settings, application relationships, file history or object bytes.

The existing v2 protocol becomes enabled only when the original explicit recovery grant **and** both bucket predicates pass. The public revalidation and completion functions also recheck the specific bucket under their unchanged parent/job locks. A change after claim cannot arm deletion. A change after the Storage request prevents completion and retains the original arm, lease and registration for inspection. Existing committed receipts remain idempotent. No application or service role gains access to the private predicate or expiration function. Existing public function OIDs, owners and ACLs remain unchanged.

No new worker, SDK dependency, version-specific object deletion API or provider lifecycle process is introduced. A private provider-policy change must remain excluded from the cleanup operating window. If an external administrator changes policy between requests, the fresh completion transaction refuses to claim permanent reclamation. This does not qualify versioned Storage or automatically repair such an incident.

The rollback restores the exact predecessor only with recovery admission closed, cron inactive, both bucket policies qualified and no armed processing job. Otherwise it refuses atomically and requires preserving evidence and rolling forward. It never clears a lease, drops a barrier or infers that an unknown original is gone.

## Qualification boundaries

The rehearsal uses a fresh nonce-owned schema249 copy, synthetic Family/Auth/TOTP actors, real PostgREST and private Storage, and the unchanged compiled cleanup worker. The migration owner is a nonsuperuser. The pinned older local Storage service lacks provider versioning fields: only its disposable metadata schema is extended to model refusal states. Metadata changes are made by the fixture bootstrap owner, independently of the migration operator. The scheduler executes no jobs; its synthetic catalog row tests the rollback condition only.

This qualifies refusal of versioned/unknown policy, not permanent deletion of provider versions, hosted dispatch, automatic expiration, physical-device behavior or a new production schema. The protected schema187 source remains read-only. Earlier failed fixture attempts are preserved rather than relabeled as acceptance.

Next: bind the qualified SQL and rollback to the current hosted predecessor and a narrowly scoped cleanup canary/recovery procedure. Keep live cron and expiration closed until that separate admission is concretely reviewed. Do not replay the consumed249 release or mobile website intents.

## Final local result

The accepted `qualified-g` run passes 42 service checks and 35 existing reference-barrier regressions. All 52 worker/observer unit tests and 27 source-policy tests pass. Local advisors add no findings; the final fixture ledger is250. The injected migration failure rolls back atomically, safe rollback restores exact function definitions/owners/ACLs, and active scheduler metadata, open admission, incompatible policy or an armed original refuse rollback. Actual lost-DELETE recovery reconciles confirmed absence without another DELETE; provider-policy refusal preserves unarmed Restore, active Undo and immutable history.

The earlier `qualified-f` full run is preserved separately. The final run adds actual SQL-null metadata and ledger/advisor assertions; earlier failures concern the disposable fixture directory or old scheduler API/defaults and remain recorded. The independent cleanup audit confirms all 30 owned containers and 6 networks from the six service runs are removed, temporary environment files are absent and protected schema187 is intact.

Evidence: `docs/family-integration/evidence/trek-521/b03d4a-cleanup-storage-policy.json`. B03d4a is locally complete; B03d4 remains in progress. No hosted dispatch, migration, website publication or activation occurred.

## B03d4b — current production and scoped canary prerequisite

The approved rollout is complete. A fresh GET-only inspection confirms Cloudflare `ba5c7ff6-f8fc-4c84-80db-bc089252b814` at100%, published source main `d0e15cea242f029ab0c156878b7add2070f84efe`, cleanup worker5, owner MFA and protected preview Access. Supabase is249. QA retirement with zero sessions was the successful release closeout, not a reason the release remained pending. Earlier “source published, migrations/activation pending” reports must not be presented as the current production status. No renewed user approval is required merely to continue this verification.

The new250 migration is a separate, locally qualified candidate and has not been installed. The read-only binding checks its original42/35 qualification and exact frozen bytes, the three predecessor cleanup function markers/owners/ACLs, normal bucket policies and closed cleanup/expiration/scheduler state. It is explicitly non-executable and does not replace full catalog/authority/session validation for installation.

An empty cleanup queue is insufficient to admit a global worker invocation: the read-only enqueue-predicate inspection finds four older trashed Trip files eligible for enqueue. Their paths and identities are not exported, and their bytes remain untouched. The worker's current enqueue/claim functions are global; pausing the public API or choosing a new synthetic job does not isolate those existing originals. A synthetic canary must first acquire an explicit job/path scope enforced before enqueue, claim and recovery, with non-canary originals unchanged. Neither a zero due count nor this report authorizes dispatch.

The old inspection adapter attempted to validate the consumed249 execution package against a checkout containing migration250 and correctly refused. The new `cleanup250_readiness.py` adapter reads the immutable approved control reference and uses only the closed GET readers. It never imports or invokes the old external launcher, discovers database credentials, grants recovery, reactivates QA, publishes source, activates Cloudflare or dispatches cleanup. Fourteen tests cover source/observation refusal before credential access, changed predecessor/grants/policy, pending/armed jobs, nonzero due originals, old-launcher independence and reader cleanup after failure. Actual GET-only inspection passed.

Evidence: `docs/family-integration/evidence/trek-521/b03d4b-cleanup-hosted-readiness.json`. B03d4b remains in progress because scoped canary/recovery and installation validation remain. The pending item is technical qualification, not an unacknowledged approval.

## B03d4b — scoped candidate qualified

The separate251 candidate now provides a bounded operator-admitted job/path set and scoped service RPC/Edge transport. It never calls global enqueue or claim and preserves the existing worker5. Final local qualification passes 44 actual-service checks, 75 worker tests, TypeScript and 27 source-policy tests, including unchanged four unrelated eligible originals and a close-versus-arm race. Full scope/lease/rollback boundaries and pending hosted work: `docs/family-integration/files-scoped-cleanup-qualification.md`. The250 guard remains unchanged and undeployed; both pending migrations and the new Edge package need a superseding hosted binding. Cleanup and expiration remain closed.
