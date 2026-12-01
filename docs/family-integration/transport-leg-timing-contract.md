# B02c3a: explicit transport leg timing

The subsequent local B02c3b1 storage and copy qualification is recorded in
`transport-timing-persistence.md`. The scope below records the earlier temporal
contract checkpoint.

This is a local temporal foundation for the complete B02c3 writer. It does not
enable transport forms, add a public RPC, persist a schedule, or change hosted
Supabase. The existing manual route v1 command and its retained originals remain
unchanged.

## Why leg timing comes first

Both transport forms use `transportEndpoints.legSchedule` to retain separate
departure and arrival day/time fields for each leg. A stopover can have an arrival
at noon and a departure at 14:00. The current normalized endpoint has one
`local_date/local_time` pair; it cannot represent both events. Copying one endpoint
clock into both events would change the booking's meaning.

The complete writer must own two temporal events per logical leg and preserve
their explicit leg identities. Timing should remain relational, with itinerary
day references where applicable. This change establishes validation before that
persistence/write contract is introduced. It adds no parallel JSON storage and
does not reinterpret existing endpoint clocks or metadata.

## Date and clock intent

`transportClock` contains four required fields: `date`, `local_time`, `time_zone`
and `utc_offset_seconds`. Unknown clock, zone or offset is represented by NULL.
The date is an explicit union:

- `unspecified`: the calendar date is unknown.
- `civil`: an explicit ISO calendar date.
- `day`: the existing itinerary day UUID and its observed calendar date, which
  can be NULL for an undated proposal.

A day observation is a command precondition, not a new stored copy of the day
calendar. PostgreSQL verifies that the day belongs to the intended Trip and that
its current date still matches the observation. A foreign day is refused. After
dates are assigned, an old undated observation conflicts; a fresh observation can
resolve the clock using the same day UUID. The check never assigns today, guesses
a date from day position or silently rebases the original command.

Local clocks support minutes, optional seconds and up to six fractional digits.
`24:00`, leap seconds, offset suffixes and values requiring normalization are
refused. Calendar and resolved UTC values are bounded to years 1–9999.

A named zone can be retained while other facts remain unknown. The server checks
the exact name against its timezone catalog; abbreviations and arbitrary offset
zone expressions are refused. The database remains configured independently of
the transport's zone. Supabase documentation, “Database configuration → Managing timezones”
(`/docs/guides/database/postgres/configuration#managing-timezones`), describes
its UTC default; the implementation never changes that setting.

An explicit offset requires a complete local date, local clock and named zone.
Without that offset the instant remains unresolved, including when a full wall
clock is otherwise present. This preserves proposal intent without choosing an
occurrence of a repeated clock. A complete writer must distinguish unresolved
intent from a confirmed instant in its UI and persistence.

## Resolving an instant

The server constructs UTC from the explicit local clock and offset, then converts
that instant back through the named zone. Exact round-trip equality is required.
This rejects clocks in a DST gap and incorrect seasonal offsets. Both valid
occurrences of a repeated clock remain selectable by their distinct offsets.
This avoids PostgreSQL's default choice for ambiguous/nonexistent local inputs.
[PostgreSQL timestamp ambiguity](https://www.postgresql.org/docs/17/datetime-invalid-input.html)

The TypeScript contract performs structural validation and exact microsecond
arithmetic without using the machine's local zone. It does **not** certify that
the claimed offset matches regional timezone rules; PostgreSQL is authoritative.
The shared vectors deliberately distinguish those two responsibilities.

`family.transport-schedule.v1` carries one departure/arrival pair for each explicit
leg UUID, in route order. It accepts 1–63 unique legs and rejects unknown fields.
Resolved instants must be nondecreasing, including across unresolved events;
unknown events do not supply inferred duration. Ordering uses UTC rather than
wall clock/date strings, so overnight flights, the date line and repeated clocks
are handled consistently. Equal known instants are permitted; this primitive
does not invent a minimum journey duration.

## Database boundary

The forward migration introduces only:

- `family_auth.transport_clock_instant_v1(uuid,jsonb)`, returning a verified
  instant or NULL for unresolved intent.
- `family_auth.validate_transport_schedule_v1(uuid,jsonb)`, checking ordered
  temporal intent and day observations.

Both are private `SECURITY INVOKER` functions with an empty fixed search path.
PUBLIC, anon, authenticated and service_role receive no execution grant. They
provide no write authority. The eventual complete writer must lock and authorize
the Trip, match every timing pair to the exact route leg, validate catalogs and
linked companions, and retain its original request/outcome atomically.

No table rows, prior migration, v1 route contract, primary request/RPC admission,
native control flag or existing receipt format is changed. Existing clock- or
catalog-bearing routes remain outside the v1 route-only writer.

## Qualification and remaining work

The shared 46 clock vectors cover partial facts, invalid shapes, microseconds,
boundary years, New York DST gaps/folds, Lord Howe half-hour transitions,
Kathmandu/Chatham offsets, incorrect zones/offsets and malformed calendar values.
Client tests also cover separate stopover events, route chronology and bounded
logical identities. Physical PostgreSQL tests additionally exercise owned day
observations, temporary date assignment through the existing guarded calendar
writer using a real GoTrue/TOTP session, private privileges, session-zone
independence and forced migration rollback without changing the business graph.

Run `supabase/tests/transport_schedule.py` against an explicitly marked local
source with a fresh `/private/tmp/family-transport-clocks-*` fixture directory.
It uses the same guarded RAM-only schema196 fixture as the prior transport
qualification, then applies only this unpublished migration. It removes only its
new owned resources. Managed hosted advisors are not a substitute for this local
check; no hosted DDL or hosted advisor result is claimed.

The next B02c3 work is normalized temporal persistence, catalog/header/creation
and linked stay/governance contracts, followed by complete desktop/phone form
integration. Full App, installed-worker, prior-client and B02d acceptance still
precede production admission. These temporal primitives alone do not complete
that functionality.
