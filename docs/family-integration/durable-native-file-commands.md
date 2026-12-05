# B03b2 — durable native file notes, stars and attachments

Locally qualified candidate only. Production remains schema240 and the frozen Cloudflare artifact/source; no Supabase migration, grant, Edge deployment, publication or hosted setting changed. Normal website startup does not set `fileCommands`. The candidate requires `completePlanner`, installed command availability and current published Direct metadata authority. File Trash/purge, bulk operations and unqualified assignment/receipt companions remain closed.

## Correct target identities

The planner renders saved `trip_plan_locations`, whereas the previous file contract names global `public.places`. Their UUIDs are separate domains, even when identical. Migration `20261204224512_family_trip_file_saved_location_targets.sql` adds a distinct saved-location reference, a same-Trip compound foreign key and supporting indexes; it strengthens the file/Trip foreign key using the existing unique identity. It preserves legacy catalog links with visible read-only labels. New pickers operate on saved locations. Retained references to a later Trashed location remain present without admitting a new link to that location.

The versioned v2 context, desired-state command, outcome and locked full Files view support location, legacy place, booking and day target kinds explicitly. They reuse the private original decision registry, preserving operation identity across versions. Existing v1 calls refuse a new location rather than mislabel it as a day. Every new RPC/private helper is closed to API roles by default. The rollback refuses retained v2 decisions or location references; it never erases them.

Adding the link column exposed old day Undo code that copied rows by column position. The migration uses explicit archive columns and compatible comparisons, keeping both current and pre-migration retained day attachments restorable. No historical archive field or original media is discarded.

## Native command and recovery

The existing desktop and phone note, star and saved-location/booking link controls delegate through one installed file command port. It captures the rendered file context and complete planner revision, current actor/session/source/layer and native identity mappings. It never silently rebases an old UI edit or falls back to the legacy star toggle or primary-link columns. New metadata edits wait for unresolved upload originals; confirmed upload history and original bytes remain intact.

A source-owned generic queue row retains the exact intent before sending. The new protocol is excluded from generic background replay and generic manual retry. One operation has one explicit desired star/note/link state; duplicate clicks coalesce. Lost replies are inspected by operation identity. A confirmed result is acknowledged locally only after a current complete planner read and exact file observation publish under the queue/read guard. A separate checked file receipt guard leaves native-stay admission unchanged. Cold reload, current source/account checks and exclusive recovery prevent another actor, source, Trip or stale session from sending an old original. A fresh authorized MFA session can inspect or explicitly cancel it. Cancellation restores the full current view and preserves the terminal SQL decision.

## Qualification

38 SQL/Auth/TOTP/PostgREST cases pass, including foreign/Trashed targets, compound constraints, old/new same-UUID domains, atomic batches, duplicate/racing operations, permissions and both generations of day Undo. Real Storage objects support the day retention checks. Failure injection, empty rollback/reapply and refusal of rollback after history pass. Local advisors add zero warnings/errors. The owned database owner runs without superuser.

Seven complete-cohort cases pass against real local SQL, Auth/TOTP, Storage and the compiled finalizer: upload then native notes/stars/location/booking changes, exact original bytes, double-click, lost committed response, failed complete refresh, offline cold retry, fresh MFA cancellation and membership suspension/recovery. Thirteen built Chrome checks cover actual desktop/phone controls, notes, star, link/unlink, lost reply retention/reconciliation and viewport fit. Browser RPC/auth/policy/refresh are controlled synthetic fixtures; they are distinct from the real-service cohort acceptance. Screenshots were inspected. Diagnostic generations remain unpromoted.

444 client regression checks across18files pass with no skipped tests, including v1/v2 strict wire contracts, retained session/queue behavior, upload coordination, planner/calendar/governance and native file controls. Client TypeScript and66source contracts pass. Targeted lint adds no findings;17existing warnings remain in unchanged portions of touched files. The full production artifact is not rebuilt or admitted by this unit. Raw migration/rollback/owned-service runners remain private; the complete client API, recovery, UI and test/browser source and synthetic wire fixture remain retained in the source export.

## Continue

B03c: finish file Trash/restore/purge, metadata recovery when its file was subsequently Trashed, and partial bulk outcomes with durable recovery, reference-safe cleanup and large-original retention/export. Cleanup remains separately controlled. B03d qualifies the complete Files release; B04/B07 coordinate receipt/assignment companions. TREK v5.2.2 stays deferred. No outside-chat user action is needed for the next local unit. The current checkpoint stays local; no new external-drive copy is authorized or claimed.
