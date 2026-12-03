# Explicit hotel and ordinary booking conversion

B02e3c5a adds `family.booking-type-conversion-choice.v1` and two private,
non-writing PostgreSQL helpers. It prepares the choices required for a later
observed conversion command. It does not install that command, change the
existing reservation guards, enable a form control or permit normal authoring.

## Preserve one reservation identity

Converting a reservation should keep its primary key, travelers, files, costs,
confirmation, independent calendar choices and unknown vendor metadata. Deleting
and recreating a reservation would make those references harder to preserve.
Copying a stay's check-in guidance into reservation timestamps would conflate
separate business facts. Neither approach is appropriate.

The existing `trip_reservations` header remains the reservation authority.
`trip_stay_booking_links` remains the relationship to independent lodging plans;
removing that relationship preserves the stay and its arrival stop. The selected
reservation visit remains independent of that arrival. Catalog identities and
Trip-owned venue overrides also remain separate.

Exactly one conversion endpoint is `hotel`; the other is restaurant, event,
tour, parking or other. Ordinary-to-ordinary edits retain their existing protocol.
Transport conversions retain their separately qualified model.

## Explicit choices

Every conversion supplies its observed source type, final type and a bounded
reason. Timing is explicitly retained or replaced with the existing exact
microsecond/date/day/zone intent. Retain returns no derived clocks or dates.
Replacing legacy clocks requires a replacement reason and validates actual
owned day observations, zone membership and DST offsets on the server.

The venue is retained from classified state or explicitly set to the complete
nullable location/address pair. An unclassified venue or a legacy catalog pointer
requires explicit classification; metadata is never treated as a place update.
The visit is explicitly retained or selected/cleared. A new selection must be
active and belong to the same Trip. An exact existing retained reference may
remain without becoming a general selectable pool entry.

A hotel target may retain the absence of a stay, link an available active stay,
or create a complete independent stay. An ordinary target must explicitly unlink
an existing stay. A retained trashed stay must first be restored. New lodging
creation and shared lodging edits reuse the existing location companion, require
an explicit matching final venue, and validate affected references before any
write. A new stay validates owned observed days, its separate guidance window,
location, arrival policy and allocated identities. No temporary place, stay or
proposal row is created by resolution.

## Database architecture and remaining implementation

The existing `trip_reservation_timings` and event tables are already normalized:
one timing intent per reservation and one row per start/end event, with
same-Trip day references. [B02e3c5b1 storage and history](booking-conversion-storage.md)
now extends their invariant to hotel reservation clocks while retaining ordinary
checks and historical signatures. No second hotel clock table is introduced.
Existing header/type permits remain unchanged; this foundation cannot convert a
classified reservation through an older command or a raw type flip.

Immutable per-operation originals and results now capture complete actual
before/after snapshots, exact vendor metadata and an explicit resolution, with
consecutive history and same-transaction completion guards. Repeated conversions
create new events. Their booking identities remain reserved after deletion.
Existing legacy timing originals remain immutable.

The next atomic writer must lock the Trip and affected aggregate, bind the full
opening observation, recheck current Family/session/MFA and combined
booking/schedule/location authority, apply one Direct/Propose unit, and bind any
new transaction permit to exact before/after facts. The private resolver and
audit actor binding are neither authorization nor concurrency-complete writers.

Coherent reads, copy/export and historical readers must preserve conversion
lineage and generic timing before new writer admission. Old immutable wire
formats and recovery records must stay valid. The UI then needs an explicit
conversion review, retained original intent, final outcome recovery and actual
desktop/phone acceptance. Remaining cost/file/import effects must be completed
and qualified as coherent units before the full-form acceptance stage finishes;
unsupported effects continue to refuse the entire save.

No new lookup table or enum is needed for this finite choice contract. No
cross-row `CHECK` is used for changing reference facts: existing composite foreign
keys and a future controlled transaction enforce their actual ownership. This
follows PostgreSQL's [constraint guidance](https://www.postgresql.org/docs/17/ddl-constraints.html).
Helpers use an empty search path, invoker rights, explicit volatility and no
client or service-role grants, consistent with [Supabase function guidance](https://supabase.com/docs/guides/database/functions).

## Qualification

Shared client/SQL vectors exercise strict shape, direction, complete choices,
null/omission, byte bounds, companion compatibility and allocated identities.
The owned local database/API fixture checks actual references, linked stays,
legacy precision, replacement timing, no business DML, old-writer whole-unit
refusal, helper isolation and forced migration rollback. This is local contract
qualification; it does not certify conversion saves or production readiness.
