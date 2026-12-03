# Hotel booking and stay companions

B02e3c4a defines the private companion grammar and an omission-preserving merge.
It does not enable a booking writer, a public RPC or a website control. The next
chunk must bind these primitives to current observations, Family authority,
one transaction and immutable operation/review recovery before admission.

The locally qualified existing-lodging implementation is documented in
[Observed atomic hotel booking units](observed-hotel-booking-units.md).
Saved-location creation/address companions and website admission remain separate
steps; the foundation's merge alone is not an authorized writer.

## Keep the existing relational authorities

Hotel reservations, lodging plans and owned arrival stops are different facts.
`trip_reservations` owns the reservation title, status, confirmation, notes,
calendar/instant facts and its existing catalog identity. `trip_stays` owns the
lodging location, guidance clocks, check-in window, time zone and independent
stay notes. `trip_stay_day_spans` relates numbered itinerary days without inventing
dates. `trip_stay_booking_links` owns the optional one-to-one relationship.
`schedule_items.owning_stay_id` records arrival ownership.

These existing tables already express the domain. Adding another hotel table,
copying editable stay facts into reservation metadata or storing an editable
JSON aggregate would introduce competing authorities. This foundation adds
three private validation/merge functions and no business tables or columns.
The command document is an intent; its eventual immutable ledger is not a second
editable business record.

Stay guidance uses the existing `time(0)` columns. It accepts exact `HH:MM` or
`HH:MM:SS`, rejecting fractional input that those columns would round. Guidance
does not confirm an appointment instant or supply an offset. The separately
qualified ordinary-booking timing model remains responsible for ordinary
reservation clocks and retains their microseconds. Existing hotel timestamps
and unknown vendor metadata must survive independently.

## Explicit companion choices

`family.hotel-booking-companion.v1` distinguishes five choices:

- `retain` preserves the current relationship and all stay facts. On a new
  booking, it preserves the absence of a link; it does not invent a stay.
- `unlink` requests only removal of the relationship. It does not delete or
  rewrite the stay, reservation or arrival.
- `link` selects an existing stay without editing its facts.
- `create` supplies a distinct stay identity and every normalized target field.
- `update` identifies the currently linked stay and supplies only explicit
  changes, plus an arrival policy. The future writer must refuse an attempt to
  edit a different stay through this choice.

Arrival policy is `preserve`, `ensure` with an explicitly allocated visit UUID,
or `release`. Preserve/release cannot hide an extra allocated UUID. A newly
created stay cannot release a nonexistent owned arrival. These are policy
requests: the grammar alone does not establish ownership, availability or
same-Trip references.

## Omission and explicit clear

An update patch may change location, the complete date basis, the three guidance
clocks, check-in window day offset, named zone or independent stay notes. Omitting
a key preserves the complete observed original value. `null` explicitly clears
only nullable fields. Empty notes remain explicit text; `undefined`, unknown
keys, raw metadata and reservation/location fields are refused.

For example, a phone checkout edit must preserve an unexposed desktop window,
its overnight choice, the named zone and stay notes. Clearing a window end while
retaining an overnight offset is inconsistent; the complete patch must explicitly
clear the end and choose offset zero. Moving the check-in past an inherited end
cannot silently discard that end or invent a new day offset. The merged target
must satisfy the complete window invariant.

Dates are a complete civil range or a pair of observed numbered days. A patch
cannot replace half a date basis or turn an undated day into today. Civil ranges
and active numbered spans must remain ordered. The helpers validate shape and
order; current day ownership, index and date observations still belong to the
future observed writer. Named-zone membership is certified by the existing
PostgreSQL catalog helper, not by the browser or the machine's current zone.

`resolve_hotel_stay_patch_v1` validates the supplied original and patch, then
returns a new complete target. It performs no DML or locking. Its supplied
original is not trusted client authority: the future writer must obtain the
current original itself, after checking the author's complete opening observation
under the Trip recovery lock. Outcomes and historic requests must never be
silently merged against newer facts.

The pure merge retains supplied clock text. The writer must compare typed stored
values when deciding whether business facts changed, so equivalent `15:00` and
`15:00:00` guidance does not advance a revision merely because of presentation.

## Required combined writer and website work

The next chunk must make the booking header, explicit Person selection, optional
stay/link and owned-arrival changes one Direct/Propose unit. Current authority in
both reservation and schedule domains is required whenever the unit touches a
stay or its relationship. It must recheck author/session, Trip, booking, roster,
selected lodging/stay, day observations and arrival state before publishing or
approving. Existing catalog/location matching and one-to-one link constraints
remain active. An unlink/retain operation must preserve legacy hotel timestamps,
calendar dates, confirmation, unknown metadata and the independent stay notes.

Reuse existing private domain operations where they provide the right semantics;
do not orchestrate two public saves or create independent child proposals.
Version the complete booking protocol so old requests and receipts remain exact.
Any new transaction permit must bind the actor/session and exact before/after
projection, and must close before commit. No generic permission switch is needed.

Location creation/address editing requires an explicit observed location choice.
The form's `create_accommodation.venue` cannot authorize geocoding, a catalog
change or an update to a shared saved place. That bridge must be implemented and
qualified with the combined writer; it must not be replaced by a guessed place
or a partial booking save. File, cost and import operations retain their existing
separate qualification requirements.

After the backend protocol, integrate a coherent read and complete opening
context into the shared desktop/phone forms. Preserve fields the current shell
does not edit. Then qualify proposal/review/withdrawal, stale refusal, exact
retry/cancellation and cold recovery in actual desktop/phone browsers before
normal startup admission or a controlled rollout.

## Qualification boundary

The shared vectors exercise omission, explicit clear, overnight consistency,
independent notes, civil/undated ranges, precision, Unicode byte limits, explicit
link/arrival choices and malformed/unsupported inputs. Owned SQL/Auth/TOTP/API
qualification checks the private implementation, original legacy hotel bytes,
old-writer refusal, private grants and migration rollback. Shape validation is
not full writer, browser or hosted acceptance.

PostgreSQL documents precision and time-zone semantics in its
[date/time type reference](https://www.postgresql.org/docs/17/datatype-datetime.html).
No Supabase SDK or CLI upgrade is part of this work; the
[current changelog](https://supabase.com/changelog) was checked before adding the
private SQL helpers.
