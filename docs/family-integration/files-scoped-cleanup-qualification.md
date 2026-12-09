# B03d4b — isolation before hosted cleanup qualification

The approved website remains live at `ba5c7ff6-f8fc-4c84-80db-bc089252b814`, source `source-20261204-7d16dcb`, schema249 and the original cleanup worker5. The250 policy guard and251 scope candidate are not deployed. Global cleanup, cron and retention expiration remain closed. No new approval is holding up local qualification.

## Why a separate scope

The current global worker scans for enqueue-eligible originals, then claims pending jobs and recovers armed jobs across the queue. The live read-only review found four older trashed files eligible for enqueue despite an empty queue. A new test job or paused public API cannot isolate that scan. Temporary replacements of global SQL functions would also test a different contract.

The candidate instead adds two private relational tables: one operational scope and its immutable job identities. A scope belongs to an isolated, operator-reviewed QA Family/person. Preparation precedes the new synthetic Trip, originals and jobs. Admission binds one Trip and at most eight exact job/file/path identities; attempted, foreign or earlier originals are refused. The job/file/path snapshots are audit identities that remain meaningful after disposable file registration is reclaimed. They do not reference the disposable registration by a cascading foreign key.

Application and service roles have no table access or private preparation/admission/close grants. The service can only execute the scoped public RPCs against an already admitted scope. All new public functions revoke default PUBLIC/anonymous/authenticated execution and set an empty search path. The new private helpers use invoker privileges. Foreign-key indexes support future Family/person maintenance without broad scans. The job index also prevents silently adopting the same job into another scope.

Scope identity, expiration and admitted job membership cannot be widened or rebound. The bounded lease lasts at most one hour and is independent of Trip Undo and retention. Closing stops new SQL work but does not cancel a provider request already in flight. Its original arm and lease continue to block Restore until the outcome is independently settled. Expired or closed uncertain jobs are preserved rather than automatically re-admitted or retried under a new scope.

## Runtime and lock boundaries

`dispatch-scoped-storage-cleanup` is a separate candidate Edge Function. The installed global worker and shared lease/recovery state machine remain unchanged. The new function requires the existing backend cron secret and an exact, bounded POST body containing the scope UUID. It is not a browser feature and has no scheduler.

The scoped transport sends only its six scoped RPCs. It never sends global protocol, enqueue, claim or recovery requests. Jobs must already have been explicitly queued before admission. Both SQL and the worker check exact identities; a foreign or duplicate result is refused before Storage inspection or deletion. Revalidation, completion and failure delegate to the established functions only after the scope and original identity checks.

Admission/closure take the scope row lock. Scoped work holds a shared scope lock for its SQL transaction, then takes the established Trip/file/job recovery locks. Claims update only matching scoped jobs. The original global recovery grant must stay closed. Provider-policy checks from250, current attachments, active Undo, immutable path barriers, original worker tokens and authoritative Storage absence continue to apply.

Rollback restores an unused candidate only while no scope history exists. After any preparation it refuses; preserve the history and roll forward. No provider-owned tables, stored originals, global grants, scheduler configuration or retention rights are changed by installation.

## Local qualification

Rehearsal uses nonce-owned schema251, real synthetic Auth/TOTP/PostgREST/private Storage and the offline compiled scoped entrypoint with the pinned SDK. The migration owner is a nonsuperuser. Four age-eligible but unscoped originals, an unscoped unarmed lease and an unscoped armed lease are snapshotted independently of the canary. Their graphs, bytes and leases must remain unchanged.

The first full service run is retained separately. The expanded final run adds expired-scope and close-versus-arm coverage. Earlier unsuccessful concurrency instrumentation is preserved: the observation tag initially applied to the BEGIN statement rather than the subsequent sleep statement. It was corrected in the fixture without changing candidate SQL or worker code.

Worker tests cover malformed scope manifests, foreign/duplicate claim and recovery results, retained-reference skips, closure, lost DELETE replies and same-original recovery. TypeScript checks cover the adapter and its shared core. These are local checks, not hosted acceptance, native-device qualification, versioned-Storage qualification or execution admission.

Next bind the250/251 SQL and guarded rollbacks, expected 1,199-function/owner/ACL catalog and the scoped Edge package to the current hosted predecessor. Then qualify the concrete controlled hosted canary and retirement path. Keep global cleanup and expiration off, preserve the four existing originals, and do not replay earlier release or mobile activation intents. TREK v5.2.2 remains deferred.

## Final result

The accepted `qualified-c` run passes 44 real-service checks, including the controlled close/arm race, expired-scope refusal, unchanged unrelated originals/leases, active Undo, unarmed Restore, lost DELETE and completion replies, original-token recovery, access denial and guarded rollback. All 75 worker/observer tests (23 new scoped cases plus 52 shared regressions), the adapter TypeScript check and 27 source-policy tests pass.

Advisors add no security or integrity finding. Two INFO unused-index observations for the new scope Family/person foreign-key indexes are retained and reviewed as expected on this small synthetic dataset. Global function definitions, owners and ACLs remain unchanged. All local scopes close at retirement. Independent cleanup confirms 21 owned containers and 3 networks removed, temporary environment files absent and protected schema187/marker unchanged.

Evidence: `docs/family-integration/evidence/trek-521/b03d4b-scoped-cleanup-candidate.json`. B03d4b is still in progress because packaging, the complete current predecessor/target catalog and hosted canary acceptance remain. No Supabase migration, Edge deployment, worker dispatch or website publication/activation occurred in production.

## Exact package followup

The complete249/250/251 function/owner/ACL catalogs, both scoped table descriptors and the exact seven-file Edge closure are now locally bound and qualified. All44 service checks pass against the packaged bytes. Fresh recovery and the controlled hosted installation/canary remain; this candidate is not deployed and cleanup remains closed. Current handover: `docs/family-integration/files-scoped-cleanup-package-qualification.md`.
