# Booking lifecycle: fresh recovery and full-data rehearsal

B02f4c3a completes fresh recovery preparation for the unchanged lifecycle
artifact. Production readback confirms 233 migrations, the current API session
hook, Cloudflare 4725b6ee, a healthy project, owner MFA and the QA account banned
with zero sessions. Existing cron state is preserved: Storage cleanup is
inactive and Family exports are active. No production migration, Edge update,
business write, QA reactivation, source publication or website upload occurred.
Short-lived CLI credentials were issued only for the read-only capture; they
were not saved and their process references were cleared after capture.

The new independent generation on the existing approved backup drive contains
one consistent database/Auth/Storage-metadata snapshot and 77,040 verified
original objects totaling 30,091,759,257 bytes. Every original was reused as an
independent copy or filesystem clone and SHA-verified; no transformed image or
new media download was used. The previous complete generation remains intact.
The new generation also retains the ETL source archive and a clean private
operator source archive, release binding, Cloudflare/Edge predecessor metadata,
and before/after catalog records. Known non-secret role and database settings
are retained as values, including the API session hook; unknown settings refuse
capture. Catalog and operator identities matched across capture.

The first capture stopped because its exported snapshot holder reached its 180s
idle limit during pg_dump. It produced no admitted completed generation. The
failed generation and its private diagnostics are preserved. A separate fresh
preflight/generation used a 250s holder idle limit, which outlives the unchanged
240s capture bound and precedes the 300s CLI credential expiry. Its regression
and actual bounded capture pass. No timeout was changed in hosted settings.

The completed snapshot was restored into a new, nonce-owned PostgreSQL 17 RAM
container with no network, ports, host mounts or persistent data volume. Cron
and outbound background workers were disabled. All 310 original full-column
table projections, covering 304,649 rows including Auth and Storage metadata,
match the archive with duplicate multiplicity and sequences preserved. Role
attributes, membership options, global settings, database settings and the
session hook also match. The local bootstrap grantor replaces managed platform
membership grantors; that limitation is explicit.

Each of the six unchanged pending migrations passes an injected failure with
exact catalog rollback, then applies successfully as the nonsuperuser postgres
owner. Original row projections remain identical after all six changes. Reverse
empty-state rollback returns the exact initial schema catalog and all original
rows/settings. No migration receipts were fabricated; the restored ledger stays
233. This qualifies rollback before lifecycle business writes. After real
writes, recovery must preserve lifecycle state, intents/receipts and all
old-reader/Storage guards. It must not run the empty-state teardown.

All 56 backup/capture regression checks and 66 source regression checks pass.
The seven full-data rehearsal checks pass, and the exact owned container/RAM
copy and expanded SQL file are removed. This is a logical database recovery
rehearsal. It does not qualify an entire Supabase platform recreation, Auth
encryption-key/Edge-secret reprovisioning or private Storage reupload. The
completed backup markers remain unchanged; the separate rehearsal proof binds
the exact dump rather than editing an existing marker.

Build source cfab67c45 and its 3481-file artifact remain unchanged. Its 260 actual
browser checks remain the inherited product qualification. Full release
admission and execution readiness remain false. B02f4c3b next prepares a new
guarded ordered release/rollback operator and exact packet. B02f4c3c performs
the controlled database/Edge/website release and hosted acceptance. Consumed233
executors must never be replayed. B02g follows; TREK v5.2.2 remains deferred.

Evidence: `evidence/trek-521/b02f4c3a-booking-lifecycle-fresh-recovery.json`.
The private rehearsal recipe is retained exactly as
`supabase/tests/booking_lifecycle_fresh_recovery.py`; its executed copy lives
beside the bound private capture proofs. It is a local recovery witness, not a
production executor. No outside-chat action is currently required.
