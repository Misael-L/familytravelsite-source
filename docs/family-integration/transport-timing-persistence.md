# B02c3b1: normalized transport timing storage

The local database candidate now stores separate arrival and departure events
against stable leg identities. Trip copying remaps those legs and their itinerary
day references. Unknown clocks and dates remain unknown. This is private domain
persistence; complete observed authoring, native forms and production admission
remain pending under B02c3.

## Relations and ownership

`trip_reservation_schedules` classifies one transport booking as having an
explicit schedule. Its primary key is the reservation UUID. The existing
composite booking/Trip key owns it through a cascading foreign key. This also
prevents moving a classified schedule into another Trip. Its revision records
meaningful event changes and fits the client safe-integer bound.

`trip_reservation_leg_events` has one row for each departure and arrival, keyed
by `(leg_id,event_kind)`. A composite FK binds the leg to its reservation; a
second FK binds the event to the owning classified schedule. A day-based event
references `trip_days.id` with restrictive deletion. The event guard checks that
the day belongs to the schedule's Trip.

```mermaid
flowchart LR
  Trip --> Booking
  Booking --> Leg
  Booking --> Schedule
  Schedule --> Event
  Leg --> Event
  Day[Itinerary day] --> Event
```

The schedule's Trip UUID supports its native composite ownership FK and Trip
index. Individual events do not duplicate Trip IDs, day positions, observed day
dates or resolved instants. A `civil_date` is stored only for an independently
chosen civil-date basis. A day-based clock reads its current calendar observation
from the referenced day. The existing endpoint clock and metadata fields are
preserved for unclassified legacy rows; the migration does not guess events from
them or backfill a second interpretation.

The explicit schedule parent distinguishes an unclassified legacy booking from
a classified schedule whose events are all unknown. Classification cannot be
dropped independently while its booking survives. Deferred constraints require
both events for every current leg and a complete, consistently ordered endpoint
chain. They reject partial deletion and backwards known UTC instants, including
across unknown events. Event identity and ownership are immutable.

## Calendar and mutation behavior

The private persistence primitive verifies the full ordered set of current leg
UUIDs, validates each clock using the qualified B02c3a functions, and locks the
active owning Trip and booking. Upsert compares typed values, so equivalent
clock spellings leave revisions and stored rows unchanged. Meaningful event
changes advance the schedule and existing Trip revision mechanisms.

Assigning dates to numbered days preserves event/day IDs. The read shape then
reports the assigned day date, while stored `civil_date` and unknown offsets
remain NULL. Resolved day-based clocks block calendar retargeting until a complete
date-change command can handle them atomically. Referenced days cannot be deleted
and silently lose their temporal associations.

The route-only v1 writer now reports classified schedules as uneditable. Legacy
endpoint/leg mutations and temporal header changes are refused for those bookings
until the complete transport writer exists. Prior committed route receipts remain
recoverable through the original save/outcome path. Title/notes and other
independent header fields retain their existing authorization paths.

Deleting the owning booking cascades its schedule and events. Removing one event,
all events, or just the classification while retaining the booking is refused.
Late failures roll back root rows, events and revisions together.

## Copy compatibility

The forward replacement of `copy_family_trip_v1` preserves its existing source
permission checks, serialization, proposal semantics, audit and retry receipt
path. The narrow changes are an explicit leg UUID map, preservation of the leg
seat field, and cloning the new schedule/event rows.

Booking, leg and day IDs are remapped into the destination Trip. Day references
follow the already qualified day-position mapping used by the copy operation;
explicit civil dates, clocks, zones and offsets retain their meaning. The source
schedule is unchanged. Unclassified sources remain unclassified. A late event
failure leaves no partial destination or copy receipt; retrying a committed copy
returns its original result without creating another clone.

## Access and qualification

Both new tables enable RLS and grant no SELECT or mutation privilege to PUBLIC,
anon, authenticated or service_role. Private invoker persistence/read helpers
also grant no client execution. Trigger functions use an empty fixed search path
and are revoked from those roles. The future observed writer must supply current
Family/session/MFA/permission checks, source/observation binding, audit and durable
original outcomes; the persistence primitive does not supply that authority.

The local rehearsal restores only schema/static capability data into new owned
RAM storage. It verifies forced migration rollback, preservation of the seeded
Trip/day/route graph, private access, calendar assignment, copy/remapping/retry,
concurrent equivalent persistence and late-failure atomicity. Calendar and copy
calls use a synthetic real GoTrue/TOTP session and PostgREST. Earlier temporal
contract cases are rerun against the new schema. No hosted change or full native
browser-form acceptance is claimed.

Run from the repository root with a fresh private fixture directory:

```sh
python3 supabase/tests/transport_schedule_persistence.py \
  --source-state /private/tmp/family-trek-521-delivery-20261126/s04-local-state.json \
  --fixture-dir /private/tmp/family-transport-timing-store-<fresh-generation>
```

The catalog/header/creation domain is now locally qualified in B02c3b2; see
`transport-document-domain.md`. The remaining work is
observed writer/outcome integration, linked stay/governance companions and full
desktop/phone form qualification. The public coherent reader must also carry the
new timing facts before that complete flow is admitted.
