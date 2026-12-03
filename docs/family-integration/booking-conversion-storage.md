# Shared reservation timing and conversion history

B02e3c5b1 extends the existing reservation timing invariant to hotels and introduces
private append-only conversion history. It does not add a public conversion
command, a header write permit, a normal authoring control or a data backfill.
The next observed writer must supply current authority and complete observations.

The follow-on [observed conversion writer](observed-booking-conversions.md)
documents its authority, exact transaction permits and retained recovery. The
foundation-stage boundaries below remain the scope of B02e3c5b1.

## One clock model for nontransport reservations

`trip_reservation_timings` and `trip_reservation_timing_events` remain the only
normalized reservation clock tables. Civil dates retain the existing independent
calendar authority. Numbered-day events keep same-Trip day identities and read
current civil dates from those days. Unknown dates and local clocks remain
unknown; no midnight, zone, offset or UTC instant is guessed.

The generic `assert_booking_timing_v1` retains the former ordinary-booking rules:
classified timing, exactly two events, owned observed days, valid named zones,
explicit DST offsets, exact microseconds and a matching compatibility header.
Ordinary reservations still cannot acquire hotel/catalog/transport companions.
Hotels may have their independent stay link and lodging catalog identity; their
place/transport companions remain incompatible. Existing hotel venue/stay
invariants still apply. Deferred checks on route child tables also prevent later
child inserts from invalidating a classified booking.

The historical `assert_ordinary_booking_timing_v1` signature now delegates to that
generic invariant. Its privileges and callers remain intact. No other historical
function body changes. The existing header/calendar/type write guards and
transaction permits remain unchanged, so the foundation cannot convert a
classified reservation through a raw type flip or an older save protocol.

`booking_timing_state_v1` provides a private generic state reader. Its nested
`family.ordinary-booking-timing.v1` intent name is a historical wire contract;
renaming that saved intent would invalidate existing journals. The old private
state reader and ordinary public profiles keep their existing formats. A complete
hotel-aware public read and writer remain later steps.

A reservation clock describes an appointment or reservation. Stay check-in/out
guidance, overnight check-in window, stay dates and arrival stop remain separate
facts. Adding reservation timing must not rewrite that guidance or the metadata.

## Append-only events, with complete before and after snapshots

A booking may change from hotel to event and back again. A single immutable row
keyed by reservation would lose that history. `booking_conversion_originals_v1`
therefore keys each conversion by its operation UUID and assigns a consecutive
sequence per reservation. A Trip recovery lock serializes capture. A preceding
event must have a result before another can be recorded.

The original stores the exact explicit choice, the server-resolved target,
Family/Trip/reservation identities, the declared Person/user/session identity,
and a complete actual preimage with its SHA-256 digest. From/to type columns are
generated from the immutable choice, avoiding independently editable copies.

`booking_conversion_results_v1` has one immutable result per operation, with the
actual final snapshot and digest. Before/after capture belongs to the same
PostgreSQL transaction. Deferred checks refuse a missing result, wrong final type,
changed metadata, a result that changed after capture, or final clock, venue,
visit, stay or saved-location facts that contradict the explicit resolution.
Detachment must preserve the independent stay, span and owned arrival. The
established link trigger may advance the stay revision and update timestamp;
the history retains both versions without treating those markers as changes to
its guidance, calendar or identity.

These are audit preimages and results, not editable current facts. The normalized
reservation, venue, calendar, clock, traveler, stay, file and cost relations remain
the business authorities. Snapshots include the actual booking header, calendar,
raw timing rows/events and legacy timing original, venue, linked stay/span/arrival,
linked visit, referenced locations and days, travelers, file links, expenses and
payer/share allocations, and retained route/schedule facts. They include link
records and facts, not private media bytes.

Snapshots use UTC and a fixed floating-output setting for deterministic capture.
PostgreSQL JSONB keeps numeric identifiers and timestamp microseconds; future
read/export must emit snapshot text and digests without round-tripping unknown
legacy JSON through JavaScript numbers. Snapshot capture refuses arrays over its
complete bound or a payload over 4 MiB. It never truncates an audit record.

History has no foreign key to the live reservation or to an expiring Auth
session, so deleting either does not erase committed evidence. A retained history identity
cannot be reused for a new reservation, including in another Trip. Family, Trip and
actor references retain their existing governed retention boundaries. Deleting a
Trip with retained history requires an explicit retention policy; no cascading
history deletion is introduced. Copy/export and lifecycle compatibility remain
required before admitting the new writer.

## Permissions and operational boundary

Both history tables have RLS enabled and no browser or service-role grants.
They intentionally have no permissive RLS policies. The advisor's corresponding
informational notes are reviewed alongside unused-index notes for the three
new required foreign-key indexes in an empty test database; these are not
reasons to grant access or remove those indexes. New errors, warnings and
uncovered foreign keys are refused.
Private functions revoke default execution grants and fix the search path.
Definer functions are confined to table triggers; they do not create public RPCs.
Declared actor capture checks the Person/user/Family binding and a live session.
This is not permission to change a booking: the future observed writer must
independently check current MFA/session state, the whole opening observation,
combined reservation/schedule/location authority and explicit Direct/Propose
policy before inserting history or touching business data.

Sequence, operation, Trip and actor indexes cover the intended lookups and
foreign-key access. Opaque immutable snapshots do not need a general JSON GIN
index. Cross-row facts use foreign keys and transaction/deferred triggers rather
than cross-table `CHECK` expressions, following PostgreSQL's
[constraint guidance](https://www.postgresql.org/docs/17/ddl-constraints.html).
Function exposure follows [Supabase's database-function guidance](https://supabase.com/docs/guides/database/functions).
No SDK, CLI or hosted configuration upgrade is part of this migration.

## Qualification and remaining work

Owned local qualification exercises hotel undated/confirmed clocks, microseconds,
unchanged stay guidance, historical ordinary storage behavior, complete snapshots,
repeated/concurrent conversions, partial-transaction rollback, malformed or stale
history, expired/revoked session binding, deletion survival and private access.
The migration also rehearses failure rollback, prior function/ACL comparisons and
local pinned CLI advisors. Ordinary storage and conversion-reference regressions
remain part of that fixture; obsolete assertions about absent later API versions
are explicitly excluded rather than counted as skipped product coverage.

Successful simple legacy conversions in the SQL fixture prove storage behavior
under trusted local SQL. They do not certify a public conversion flow. The next
step is the observed atomic command, exact before/after header permits, combined
authority, governance, retained retry/review recovery, then coherent reads,
copy/export lineage, explicit shared controls and actual browser acceptance.
Normal authoring remains held throughout those steps.
