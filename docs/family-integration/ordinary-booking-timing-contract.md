# Ordinary booking timing

Status: B02e3c3a temporal contract, B02e3c3b1 normalized storage and
B02e3c3b2 observed timing API. Shared website timing forms/journals, browser
acceptance and normal writer admission remain pending. Historical command
formats and transport clock primitives remain unchanged.

## Intent and confirmed instants

An ordinary booking has one named time zone and a start/end pair. Transport
legs retain their separate departure/arrival zones in the transport model.
The ordinary timing envelope is `family.ordinary-booking-timing.v1`:

```json
{
  "format": "family.ordinary-booking-timing.v1",
  "time_zone": "America/New_York",
  "start": {
    "date": { "kind": "unspecified" },
    "local_time": "09:00",
    "utc_offset_seconds": null
  },
  "end": {
    "date": { "kind": "unspecified" },
    "local_time": null,
    "utc_offset_seconds": null
  }
}
```

Each event supplies all three fields. Date basis is exactly one of:

* `{"kind":"unspecified"}`: no date or itinerary-day assertion.
* `{"kind":"civil","value":"2027-04-01"}`: an independent civil date.
* `{"kind":"day","day_id":"…","observed_civil_day":null}`: an existing
  numbered day in this Trip. Its observed civil date is null for an undated
  day or the exact current ISO date for a dated day.

The server checks day ownership and the observed date. A changed observation
is a conflict, including when an undated day has since acquired dates. Choosing
a day never creates one. This foundation rejects a reversed pair of numbered
days; the client cannot infer ordering from UUIDs.

Missing date, clock, zone or offset remains unknown. `00:00` is an explicit
midnight, distinct from a null clock. No choice implies today's date, a local
device zone, a default offset, an end time or a duration. A date-only booking
remains untimed. Unknown facts are preserved rather than replaced with
plausible defaults.

A UTC offset is whole seconds **east of UTC** and is permitted only with a
date, clock and named zone. Resolution uses exact microseconds within years
0001–9999. The PostgreSQL validator checks that the proposed instant converts
back to the identical wall clock in that named zone. A nonexistent spring
clock therefore cannot become a confirmed instant. An ambiguous autumn clock
requires an explicit valid offset; either occurrence can be selected. A null
offset preserves unresolved intent, including a wall clock that cannot yet be
confirmed. Fixed abbreviations and the `posix/` and `right/` namespaces are
excluded from this ordinary contract.

This explicit check avoids PostgreSQL's default selection for ambiguous or
invalid local timestamps. See [PostgreSQL's ambiguity rules](https://www.postgresql.org/docs/current/datetime-invalid-input.html).
Client validation checks syntax and integer arithmetic only; it does not
certify regional offsets or the ownership/current date of an itinerary day.

## End ordering and overnight choices

Independent civil dates and numbered days cannot run backwards. Confirmed end
instants cannot precede confirmed starts. An earlier end wall clock on the
same date/day is refused when either instant remains unresolved. The user
must choose a later end date/day or provide both valid offsets for a real DST
fold. No implicit overnight rollover is performed. Two wholly unspecified
dates can retain clocks as partial intent; they do not establish a duration.

The result `family.ordinary-booking-timing-result.v1` contains nullable
start/end UTC microsecond strings, resolved civil dates, compatibility
`timing_kind`/`time_zone`, and an unresolved-clock indicator. Strings avoid
JavaScript precision loss. This result is derived validation output, not a
second editable set of timing facts. A compatibility header would be `timed`
only when at least one event resolves to a confirmed instant; otherwise its
instant columns and zone remain null under the existing untimed invariant.

## Normalized persistence and compatibility

`trip_reservation_timings` is keyed to the reservation and Trip, with one
shared zone/revision. `trip_reservation_timing_events` has two typed event
rows keyed by start/end role: date basis, optional same-Trip day FK, nullable
`time` and nullable offset. Deferred checks require the complete pair and
match every confirmed instant to the existing header. Event identities are
immutable; owning/Trip and day-reference checks have supporting indexes.

The initial design proposed a civil-date column on each event. Inspection
identified the existing `trip_reservation_calendar_dates` as the authoritative
store for those same facts. The implemented event references the matching
start/end fact by its role instead, avoiding a second editable copy. A civil
basis requires that fact to exist. A day basis resolves the referenced day's
current date; it does not overwrite the separate independent calendar fact.
No opaque JSON document or extra stored timestamp becomes an authority.

`replace_ordinary_booking_timing_v1` is a private storage primitive. Its
complete parent must already have applied matching calendar/header facts in
the same transaction. It checks the owning active Trip/booking, validates
intent, canonicalizes clock text and preserves every row/revision on a no-op.
It does not authorize an actor, classify legacy timestamps or supply a public
retry protocol. No existing booking is backfilled.

Older commands cannot alter the calendar/header companions of a classified
aggregate. The versioned writer alone has an exact transaction/actor/session
permit for its before/after temporal projections. Ordinary text and
same-domain type changes preserve it. Later date assignment can give an
unconfirmed numbered-day clock its date without guessing an offset or an
instant. A confirmed day cannot move silently. Valid day changes advance the
timing observation revision; reversed ranges and missing day references fail
transactionally. Timing and events freeze with Trip Trash and survive restore.

Trip copy preserves the typed pair and remaps owned day IDs through matching
day indices/calendar facts; its existing original receipt remains authoritative
on retry. Qualification exposed the historical copy's dependence on optional
day links: an independent booking date without such a link was lost. The copy
hook now preserves the independent calendar facts of every copied booking,
including bookings without a timing aggregate and dates outside the itinerary.
Family export includes both normalized tables alongside the existing
calendar/header facts. These are existing copy/export integrations, not new
timing authoring admission or import acceptance.

## Versioned observed commands

`family.booking-unit.v3` extends the complete ordinary booking unit with a
timing choice: `{ "intent": <timing envelope>, "legacy_replacement_reason":
null }`. Creation requires the complete choice. On update, omission preserves
timing and an explicit complete empty intent clears it. Unsupported companions
are refused as a whole. Calendar facts supplied with civil timing must agree;
an unspecified date requires a null matching fact. A confirmed day clock also
requires its matching observed calendar date. Without a separate dates
companion, the writer derives that fact from the explicit confirmation. An
unconfirmed numbered-day intent can retain the independent prior date fact.

The context carries complete owned day choices. The observation binds Trip
revision, complete booking/timing/calendar state, Person roster, ordinary
references and day choices. The writer compares those facts under the Trip
lock before applying fields, people, calendar dates, instants and typed timing
as one transaction. Normalized events own the day reference; historical header
day pointers are cleared when timing is explicitly classified, preserving
independent calendar facts when planning days later move. Generic calendar
changes still refuse to move a confirmed event silently.

The existing immutable operation/resolution ledger retains the original v3
request without rewriting it into v1/v2. Direct, Propose, approval, rejection,
withdrawal and cancellation share that original. The new v3 save/outcome/review
endpoints bind current Family/Person/session and permission checks. Historical
review endpoints refuse v3 rather than applying a subset. The existing exact
review-outcome/cancellation API also serves v3 proposals without changing its
format or historical receipts.

Outcome validation checks immutable request structure, not today's day
observations or regional time-zone rules. A successor session can inspect or
cancel the retained original; it cannot silently submit it as a new request.
An acknowledgement remains recoverable after a later calendar assignment.
Fresh execution and approval always recheck current observations and offsets.

Replacing legacy or unclassified header timing requires a nonempty explicit
reason. The server captures its entire original header/calendar before any
ordinary-field edit. The private immutable provenance record preserves exact
JSON numbers, original identities and applying actor; non-finite legacy
timestamps can be explicitly replaced while remaining intact in that record.
No zone or clock is inferred from them. Copy and copy-of-copy retain the same
original lineage. Family export removes security context and emits filtered
original JSON as text so large numbers survive JavaScript serialization.

The stages remain separate: normalized persistence/observed commands; coherent
read plus shared website forms and recovery; actual desktop/phone API/browser
acceptance; hotel/stay companions; complete form acceptance and rollout.

## Coherent website read

`get_family_complete_planner_view_v4` extends the locked v3 planner packet with
`booking_timings`: one entry per reservation, including explicit null timing
for unclassified and non-ordinary bookings. Each entry binds the reservation
identity, exact normalized timing state and whether a legacy original is
retained. It exposes no original snapshot or applying-session metadata.
The existing private-session, Family/Trip authorization, AAL and aggregate-lock
checks run before reading those entries. The same 16 MiB complete-response
bound applies; missing entries are not treated as empty timing.

The client checks one-to-one booking coverage, Trip identity, the currently
observed numbered days, exact derived clocks and the compatibility header.
Confirmed instants are compared at microsecond precision across PostgreSQL
offset renderings. An unconfirmed numbered-day clock can coexist with a
different independent calendar fact; it does not silently acquire an instant
when the family assigns dates. Unclassified legacy timestamps remain opaque,
including non-finite values. Venue, retained-stop, Person allocation and lodging
checks still apply to the complete packet before native projection.

The online candidate explicitly opts into `timedBookingRead`. That option
requires the complete ordinary/allocation read; it does not switch a writer,
reviewer, journal, shared form or normal startup to the timing protocol. The
reader refuses another response generation rather than retrying an older API.
Source, actor, Trip layer, private database lease, offline/abort and inherited
local-work fences remain active through projection and later publication.
This read is a prerequisite for the shared timing controls and retained
originals, not their acceptance or deployment.

## Qualification boundary

The temporal migration adds one private, stable, invoker-only validator with
an empty search path. The storage migration adds two deny-all RLS tables,
private storage/state/constraint helpers and narrowly reviewed copy/export
hooks. Browser/service roles receive neither table access nor helper execute
grants. The command migration adds five authenticated versioned APIs and two
private deny-all tables for short-lived exact projections and immutable
originals. Its public wrappers reuse current authorization and session checks;
it does not open normal website admission. Six existing function bodies gain
only the reviewed guard/binding/version-refusal/copy/export hooks, with all
prior ACLs preserved. Forced failure tests whole-migration rollback. Existing
booking data is preserved without backfill. Real disposable Auth/TOTP/PostgREST
services exercise execution, review, cancellation, calendar transitions, copy,
export and historical-command behavior without injected claims.

Shared client/server vectors cover undated days, midnight, one-ended clocks,
explicit overnight choices, DST gaps and folds (including half-hour changes),
microseconds, supported date boundaries, named zones, changed/foreign day
observations and strict envelopes. Existing transport vectors are rerun
without changing their historical contract. These checks qualify this
backend only; they do not qualify the shared website timing editor, journal
integration, actual browser network-fault recovery or production rollout.


## Shared timing editor and retained recovery

The explicit `timedBookings` candidate requires the complete timed read,
ordinary save/review and allocation candidates together. Normal startup
continues to omit that switch. One opening owns its checked v4 reservation
projection, exact v3 context and observed days. Shared desktop/phone controls
start existing bookings in preserve mode; new bookings explicitly include a
complete timing choice, including fully blank dates and clocks. Only an
explicit legacy replacement includes a nonempty reason. Changing the common
named zone clears both confirmed offsets. Hidden generic timestamp changes
and uncoordinated file/cost/import companions refuse the entire save.

The saved-request dispatcher recognizes v3 alongside the unchanged v1/v2
contracts. Booking originals use queue schema11 and reviewer originals use
schema12; historical schemas7/9 and8/10 retain their original bytes and
terminal proofs. Generic queue replay does not interpret these requests.
Review still uses the existing durable v2 review-outcome API. Exact-author
withdrawal and successor-session inspection/cancellation retain the original
operation, scope and body. A submission receipt and its later reviewed or
cancelled outcome are distinct stages: terminal validation binds the original
identities and action while allowing the governed final status.

The shared review presents complete before/after temporal intent, day/date,
local clock, named zone and explicit offset without object placeholders or
internal identities. Stored timing/current-day consistency is checked without
rebasing an older pending proposal to today's dates. Actual desktop/phone
browser/API fault and recovery acceptance, prior installations and deployment
admission remain separate subsequent gates.
