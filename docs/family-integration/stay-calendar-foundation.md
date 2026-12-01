# B02c3d1: explicit stay calendars

This private foundation prepares linked stay companions for dated trips and
undated proposals. The later B02c3d2a and B02c3d2b batches qualify backend creation,
changes, hotel links and Trash/restore; see `governed-stay-creation.md` and
`governed-stay-changes.md`. Website forms, retained browser originals and native
acceptance remain pending. No production switch is enabled here.

## Representation

A stay has exactly one calendar basis. Existing stays retain their independent
`arrival_date` and `departure_date` facts. An itinerary-based stay stores neither
civil date and has one `trip_stay_day_spans` row, identified by its owning stay.
The subtype references stable arrival and departure `trip_days` IDs through
same-Trip composite foreign keys. It never stores a second copy of the current
day index or derived civil date.

This preserves the distinction between fixed lodging dates and a plan spanning
Day 1 to Day 3. Assigning dates to a proposal changes the latter's projection;
it does not rewrite the stay's basis or fabricate dates for an undated trip.
Reservation booking dates remain independent facts even when a hotel reservation
is linked to the stay. Existing clock/window/zone semantics remain unchanged.

A parent discriminator would duplicate subtype existence and require another
consistency rule. A single table containing both date pairs and day IDs would
make every row carry two mutually exclusive representations. The exclusive
one-to-one subtype keeps existing civil facts intact and gives its day references
ordinary foreign keys and indexes. The tradeoff is a deferred integrity check
across the parent/subtype and an extra join for itinerary-based stays.

## Integrity and concurrency

Deferred constraint triggers require one complete basis at commit. Active day
spans require arrival index <= departure index; same-day stays are valid.
Calendar reordering must preserve that invariant. Trashed stays retain historical
references even if their current day order becomes invalid. They cannot be
restored until a complete transaction explicitly corrects the order. Existing
Trash edit guards still apply; this foundation does not add a public restore UI.
Referenced days cannot be physically deleted, including references retained in
Trash. A later complete removal/recovery flow must resolve those references
explicitly; no implicit cascading deletion is introduced.

The private replacement primitive uses the existing Trip recovery advisory lock,
locks the Trip/stay and selected days, and checks exact current day observations.
An exact replay does not touch revisions or timestamps. Subtype changes advance
the owning stay and Trip revisions. It refuses calendar changes for a stay with
an owned arrival visit; only the future atomic companion flow may coordinate
those changes. This helper has no authorization or receipt protocol of its own
and is not a client API.

The subtype has RLS enabled and no client-role grants. All new helpers are in
`family_auth`, have empty search paths and explicit execute revocations. Domain
helpers use invoker privileges; internal constraint/revision triggers need their
existing trusted database execution context. No user metadata authorizes writes.

## Copy, export and compatibility

The existing copy function clones each active subtype with newly copied stay IDs
and corresponding destination day IDs. It preserves source facts and uses the
existing proposal receipt/retry transaction. A late subtype-copy failure rolls
back the whole proposal. The existing transport lineage path remains intact.

Family export adds `trip_stay_day_spans` rows only when their owning stays are
present in the same artifact. It retains the original export size and privacy
limits. Copy/export patches are guarded by exact hashes of their prior function
bodies, so an unexpected baseline fails the migration instead of being patched
at a guessed location.

The old civil stay projection refuses an itinerary-based stay with `0A000`.
Existing complete stay readers therefore refuse a partial interpretation. Civil
stays keep the original projection. The schema does not make old stay/calendar
mutation APIs into complete numbered-stay APIs.

## Local qualification

`supabase/tests/stay_calendar.py` creates a nonce-owned RAM PostgreSQL/Auth/REST
derivative from the existing local schema fixture, with only synthetic actors
and business rows. It exercises a deliberately failed migration, checks exact
rollback of compatibility functions and civil-date NOT NULL constraints, then
applies the real migration and runs stay/transport regression cases. It removes
only its owned fixture resources in `finally`.

The runner also compiles the actual client calendar validator and parses actual
SQL output without dropping fields or normalizing dates. Producer payloads,
credentials and detailed diagnostics stay in its private temporary directory.
The committed evidence records hashes and results, not Family data or sessions.
This is local qualification, not a hosted advisor or production acceptance claim.

## Next

B02c3d2a supplies observed atomic creation, explicit Direct/Propose intent,
Family review, original-command recovery and a coherent companion reader.
B02c3d2b now qualifies editing, existing-hotel linking and numbered-stay
Trash/restore with the same complete-operation rules. Website forms, retained
browser originals and desktop/phone qualification follow. Do not admit this private primitive through the generic
website write bridge.
