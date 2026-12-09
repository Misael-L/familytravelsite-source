# B03d4c — normal cleanup policy preparation

This unit prepares a retention decision and a verified read-only inventory. It does not install a policy, enable cleanup, expire Undo, enqueue work or delete an original. Production remains schema251, global worker5, scoped worker1 and the accepted Cloudflare website. The four scoped canary histories remain closed and all eight jobs remain settled.

## Current inventory and decision

The installed enqueue logic identifies four eligible, previously trashed Trip files, totalling6,467,166 bytes. They are existing family uploads, not synthetic QA files. Their live registrations and Storage metadata match the originals preserved during B03d4b. No current orphan or unreferenced-media candidates were found. There are no pending jobs or active retained day-file links in this observation. Those are point-in-time observations, not assumptions about future uploads or Undo.

Preserve existing Trash when automatic cleanup is first introduced. Retain the existing30-day Trash period for files trashed after that first admission. An owner may still explicitly request permanent deletion of an older file through a separately qualified, authorized purge command. Enabling a scheduler must not silently become authorization to remove all historic Trash.

The simulator uses the inspection timestamp as a hypothetical first-admission boundary. All four current candidates are classified `retain_pre_activation_trash`; none becomes an automatically admitted deletion. That timestamp is not a persisted activation, and the simulation grants no execution permission.

## Separate rules for separate business actions

The first normal release should support two rules in `trip-files`: explicit `purge_trip_file` and automatic `trash_expired`. A confirmed explicit purge must not wait another30 days. Its new queued original must be tied to its authorized command and fall after that rule's first admission; unresolved or pre-admission jobs require inspection. Automatic Trash cleanup requires both `deleted_at` after first admission and at least30 elapsed UTC days. Restoring and later trashing a file creates a new Trash event; toggling cleanup off and on must not move the original admission boundary.

Both routes must recheck current Trip identity, file identity, live references, booking recovery, day Undo, deletion barriers and provider policy immediately before arming. Existing serialized Trip/reference guards remain part of the contract. A provider timeout or unknown response retains the original job, token and arm. Confirmed absence may settle that same original without issuing another DELETE. Completed arms remain immutable evidence.

Keep unregistered upload cleanup, unreferenced family media and Journey media disabled during this first normal admission. The installed enqueuer selects `journey-media`, while worker5 only removes from `family` and `trip-files`. The old unreferenced-media selection also has no registration-age grace period. Neither path should inherit permission from enabling Trip-file cleanup. Their upload/reference/grace contracts need qualification with the associated feature work. They have no current eligible cohort in this observation.

## Recommended relational design for the next implementation

Use a small private policy relation with a composite key `(bucket_id, cleanup_kind)`. Each rule has its enabled state, immutable first-admission timestamp, bounded minimum age, monotonic revision and supported policy version. Initialize all rules disabled. Limit the first release to the two known Trip-file rule pairs. Do not use a global EXECUTE grant as the business policy, embed personal file IDs in SQL, or reuse uncertainty barriers as administrative retention holds.

An append-only policy event relation records each enable/disable decision, its rule/revision, unchanged cohort boundary, operator and concrete release evidence. Keep these relations outside the Data API, deny application/service table writes and enforce identity/cohort/event immutability in PostgreSQL. A privileged, bounded operator transaction changes policy; application settings do not. First admission is recorded by the server once, never supplied or backdated by a browser. The small rule relation needs its composite primary key; job selection should continue using the existing bounded due-job indexes and locks.

Normal enqueue, claim and revalidation must all enforce the same typed rule and cohort. Claiming an existing queued job must not bypass admission because it was created through a different API. Completion/reconciliation of an already-armed original is a distinct operation from admitting new deletion, so disabling new cleanup cannot justify clearing an uncertain arm or issuing a repeat deletion.

Use an explicitly versioned protocol for the new worker/rule semantics. Worker5 currently treats one recovery EXECUTE grant as its global `enabled` flag. A new policy protocol must make an old worker refuse work rather than interpret changed semantics as the old grant switch. Preserve the accepted v2 package, scope251 source and consumed release owners; build and qualify the new paired package separately. Only after exact schema/source validation, recovery preservation and real-service acceptance should normal scheduling be admitted. Keep network calls outside SQL transactions and preserve bounded claims, statement/lock timeouts and unknown-provider refusal.

## Undo retention

An active day Undo keeps its file original. Neither elapsed time nor a later Trip revision releases that hold. The existing explicit expiration function stays ungranted and unscheduled. Immutable history and retained identity rows survive physical cleanup after a separately authorized expiration or completed Undo. This unit proposes no automatic Undo expiry and no deletion of history.

## Qualification and implementation boundary

The read-only inventory is checked against the actual251 function/owner/ACL/private-table model and all six installed global-worker sources. The preview reproduces the installed enqueue selection, including active-Trip and booking-retention exclusions. A disposable local database/Storage test compares its exact original identities with the real enqueue function inside a transaction that is rolled back. It exercises all three legacy enqueue categories, Journey selection, recent Trash, trashed Trips and active Undo. It starts no deletion worker and issues no provider DELETE. Separate tests cover30-day/offset boundaries, retention, unknown observations, truncated inventories and source drift.

This qualifies policy preparation and the legacy inventory, not the proposed normal writer, manual-purge admission, new schema, paired worker or production activation. Those are the next implementation unit. Current schemas, grants, cron states, provider settings, QA disablement and the website remain unchanged. Raw original names, paths and readbacks stay in private evidence, outside published website source. TREK v5.2.2 remains deferred.
