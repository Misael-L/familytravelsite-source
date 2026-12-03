# Observed hotel address and Trip-place companions

B02e3c4b2 extends the locally qualified hotel unit with booking-owned addresses
and explicit saved-place creation/edits. Schema224 remains a local candidate.
Shared website forms, retained browser journals, actual desktop/phone acceptance
and normal writer admission remain subsequent delivery gates.

## Separate reservation facts from shared place facts

A hotel reservation can have an address without a stay, selected itinerary days
or a saved place. Its independent address belongs to the existing normalized
`trip_reservation_venues` relation. It must not overwrite the global hotel catalog
or an address shared by other Trip stays and visits. Trip-owned overrides remain
in `trip_plan_locations`; the catalog remains authoritative for inherited facts.
No duplicate venue table or free-form metadata property is introduced.

The three states are intentional: no venue row means unclassified legacy data;
an explicit row with both nullable fields empty means a classified clear; a row
with either field set contains the explicitly selected venue facts. A later read
must not fall back to an unknown legacy metadata address after an explicit clear.
Unknown metadata and legacy timestamps remain untouched. Ordinary booking venues
still require at least one nonempty fact. Their parent/type triggers preserve
that rule, including transitions from an explicitly empty hotel venue.

Same-Trip composite foreign keys, original RLS and grants remain authoritative.
Deferred relational checks require any selected hotel venue location, linked stay
location and nonnull header hotel catalog identity to agree at transaction end.
This permits one atomic replacement, with no permissive transaction bypass.
An old v4 command cannot silently move a typed venue's linked stay elsewhere.

## Explicit location intent

`family.booking-unit.v5` adds `locations_sha256` to the original observation,
a required `family.hotel-location-companion.v1` choice and an independent
`booking.venue` pair. Creation requires the full nullable venue pair. Omission on
update preserves its exact previous state; an explicit empty pair records a clear.

The location companion has three choices:

- Retain makes no saved-place change and cannot contain hidden changes.
- Create Manual requires an unused caller-allocated location UUID, explicit name,
  nullable address and nullable complete coordinate pair. It creates a Trip-owned
  place, without inserting or editing the global catalog.
- Update identifies an active same-Trip lodging place, patches only explicitly
  supplied name/address/pin fields, and acknowledges its complete affected set.

Every non-retain companion must identify the explicitly selected booking venue.
It cannot publish an unrelated place edit. Name/address limits follow the saved
place model (500/2,000 characters); canonical whitespace, nulls, exact keys and
complete request byte bounds are checked. A manual name cannot be cleared.
A nullable catalog override resets inheritance; omission preserves the override.
Coordinate values use exact decimal strings, up to eight fractional digits,
within latitude/longitude bounds. Unknown coordinates remain null; no zeros,
external geocoding or rounded browser numbers are invented.

Shared edits acknowledge all active stay and visit UUIDs and booking references,
plus counts of retained stays/visits. Retained contents are not exposed as active
choices. The complete original observation also binds all saved-place/venue rows,
so new references, concurrent overrides and address changes fail as a whole.
The server refuses oversized complete reads and intents rather than truncating
an affected set. There is no implicit mass edit of referencing reservation text.

## One transaction, combined authority and recovery

The existing booking operation/resolution ledger stores the exact v5 original.
Its bounded command constraint now matches v4 (196,608 bytes), v5 (229,376 bytes)
and earlier protocols (131,072 bytes). This also repairs the previous v4 ledger
mismatch; admitted large originals and unknown cancellation fences fit storage.
No child operation, public child save, second proposal or replacement ledger is
created. Booking-only venue edits need reservation authority; an explicit stay
companion additionally needs schedule authority. A saved-place creation or shared
edit requires current reservation, schedule and place authority together in the
requested Direct/Propose mode. Reviewer approval and rejection require the same
current Direct domains. A booking-address-only change never gains place access.

Proposal validation checks a prospective new place and stay without temporary
business DML. Approval creates or updates the place, applies the hotel/stay/arrival
unit, aligns an explicitly selected lodging catalog identity and saves the venue
inside the original Trip lock and transaction. Private child observations account
only for preceding writes of this same checked operation. They cannot rebase an
external stale original. Any late child failure rolls the whole transaction back.

V1 through v4 commands and outcomes retain their original grammars and receipts.
V5 review explicitly rejects other protocols; earlier reviewers reject v5. Receipt
v1, review envelope v1 and review-dispatch outcome v2 remain valid. Final outcomes
bind the original identity, actor, action and final status, including a proposed
unit later approved as committed. A successor session can inspect/cancel the
original without dispatching the old session's command. Unknown cancellation
checks immutable intent and authority, without revalidating mutable location,
day, catalog, named-zone or affected-reference facts.

Generic copy/export already handles the venue relation. Trip copy remaps its
saved-location and reservation identities, including explicitly empty rows;
portable Family export retains original proposal intent without session IDs.
No unresolved proposal becomes published business state through copy.

## Qualification boundary

Owned SQL/Auth/TOTP/PostgREST checks exercise address-only hotels, new manual
places with and without stays, moves preserving guidance/arrival identity,
shared-place acknowledgement, inherited overrides, exact coordinates, three-domain
authority, whole-unit proposals and reviews, cancellation/recovery, concurrency,
late failure, historical protocols, deferred consistency, copy/export and old
hotel regression flows. Client checks validate synthetic actual API packets.
The forced failed migration restores existing bodies, ACLs and business state.
Temporary services are removed; source databases and hosted services are preserved.

Next is B02e3c4c: coherent website read, shared desktop/phone forms and retained
recovery. B02e3c4d qualifies actual browser/API acceptance. Hotel/ordinary conversion
needs explicit link/timing policy in B02e3c5 before normal writer admission.
TREK v5.2.2 remains deferred. No hosted migration, source publication, Cloudflare
activation or QA reactivation belongs to this local batch.
