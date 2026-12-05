# B03c1 — observed file lifecycle foundation

Locally qualified closed backend/client protocol only. Production stays schema240 and the frozen Cloudflare artifact/source. No hosted migration, grant, worker, scheduler, source publication or native port is enabled. B03c remains in progress.

## Model and observed commands

Migration `20261204233946_family_observed_file_lifecycle.sql` adds versioned current/lifecycle-list, execute and outcome functions. The model distinguishes active, Trashed, purge queued, retry, failed, deleting and worker-confirmed purged states. A queued acknowledgement always declares `bytes_deleted:false`; it never promises reclaimed storage. An absent metadata row alone cannot prove purge. A terminal current read requires the matching completed, armed cleanup proof with a deletion completion reason and no registered Storage object. Unrelated or missing file identities remain unavailable, rather than becoming fabricated tombstones.

Explicit desired Trash/restore/purge commands carry the original actor/session/source scope, Trip revision and complete lifecycle digest. The existing private immutable file-command decision registry retains the exact intent and receipt, without cascading references to physically removed files. Metadata and lifecycle operations share one operation namespace, so an old UUID cannot be reinterpreted as another action. Same exact retries return the original receipt even after later restore or purge; changed payloads refuse. A fresh authorized MFA session can inspect/cancel an earlier original but cannot execute it. Current published Direct `trip.files.trash` authority is independent of file-metadata authority.

Trash and restore preserve file identity, names, notes, normalized links and original bytes. Ordinary downloads of a Trashed file are denied by existing Storage policies. Restore of an available original is allowed before cleanup work starts. Purge requires an observed Trashed file with no live attachment references or day-Undo retention. It queues one matching existing cleanup job without deleting a Storage row or object. An unrelated open job cannot be silently repurposed. Guarded rollback refuses any retained lifecycle decision, including cancellation. Existing v1/v2 metadata APIs and their history are unchanged.

## Purge uncertainty takes precedence

Review found that the legacy worker failure helper clears `delete_armed_at`. That does not prove that an in-flight Storage deletion stopped. The new lifecycle snapshot therefore records `purge_started` from protected attempted-job history by Storage path, including older attempts and different legacy file identities. Restore refuses once a deletion attempt exists, even when the latest job is new/unattempted or its armed flag was cleared. The new partial path/attempt index supports that lookup without duplicating business metadata.

Recovery/Trip locking follows the existing order. File/link rows are locked; lifecycle reads deliberately avoid File-to-cleanup-job row locks because the existing finisher holds Job-to-File locks. Worker deletion arming shares the recovery lease. No actual Storage metadata or bytes are changed by the migration or commands. The original queued job history must not be pruned to bypass the purge boundary.

## Qualification

42 real SQL/Auth/TOTP/Storage cases pass under a nonsuperuser managed owner. Coverage includes exact retry/no-op behavior, competing observations, concurrent duplicate/cancel races, malformed/foreign/stale requests, separate metadata-vs-Trash permission, real sign-out/MFA/membership changes, live/day-history references, truthful retry/dead-letter state, pre-attempt restore and existing-worker skip, armed refusal, an actual synthetic Storage API deletion followed by existing-worker SQL completion, retained metadata receipts after Trash, and uncertain-delete/path-identity bypass attempts. Injected failure rollback, empty rollback/reapply and refusal after immutable history pass. Local advisors add zero warnings/errors.

123 client checks across five suites pass with zero skipped tests. They include strict new public codecs and RPC binding, actual sanitized SQL contexts/receipts, rejection of false byte-deletion claims, uncertain restore permission, mixed-scope/duplicate views, and existing v1/v2 metadata/session/startup compatibility. TypeScript and targeted lint pass with zero new warnings; all66source contracts pass. No new native desktop/phone or whole Files-release acceptance is claimed by this closed foundation.

All disposable service resources and credentials are removed, and the protected source remains schema187. Raw migration, rollback and owned-service runner remain private; complete public client codecs/RPC/tests and the synthetic wire fixture are retained in the source export. The consumed schema240 rollout package must continue refusing all newer migrations. The frozen production artifact and previous pending migration hashes remain unchanged. This checkpoint stays local; no new external-drive backup copy is authorized or claimed.

## Next delivery order

B03c2 now takes precedence: qualify reference-safe cleanup and ambiguous deletion recovery, including legacy entry points, lease failure/reclaim, newly attached or day-retained references, and uploads/finalizer retries that must not revive purged paths. Keep all worker/native admission closed until this passes. A claimed/queued/dead-letter job is not proof of deletion, and clearing an armed flag must not release an uncertain object.

B03c3 then connects complete active/Trash native views, retained individual and bounded partial-bulk originals, exact per-item outcomes, and current-view confirmation. Recover committed metadata originals when the file was subsequently Trashed or purged; never rebase a selected batch through a client loop or silently drop its other items. B03c4 qualifies large-original retention/export. B03d qualifies the full Files release. B04/B07 companions and TREK v5.2.2 remain separate/deferred. No outside-chat user action is needed for the next local unit.
