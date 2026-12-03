# Observed hotel and ordinary booking conversion units

B02e3c5b2 adds a versioned conversion writer to the existing booking operation
ledger. It builds on the [explicit choice contract](booking-type-conversion-contract.md)
and [shared timing and immutable history](booking-conversion-storage.md).
This is a local backend and wire-contract candidate. Normal website admission,
shared authoring controls, deployment and upstream reconciliation remain later work.

## One operation, one transaction

`family.booking-unit.v6` updates an existing reservation. Exactly one side of its
explicit conversion is a hotel; the other is restaurant, event, tour, parking or
other. The command retains its operation UUID, exact opening scope and complete
observation, text patch, desired sorted Person allocation and explicit conversion
choice. It cannot smuggle dates, metadata, file/cost effects or a separate hotel,
venue, visit or timing patch through the booking header.

The choice owns timing retain/replacement, venue retain/set/clear, visit
retain/set/clear, stay retain/link/create/unlink and permitted manual or shared
lodging edits. A new stay and its owned arrival can be created with a manual
lodging in the same transaction. Stay guidance remains independent of reservation
clocks and dates. Legacy metadata and microseconds remain in PostgreSQL without
a JavaScript number round-trip.

A hotel cannot carry an ordinary `schedule_item_id` visit link. Converting a
linked ordinary reservation to hotel therefore requires an explicit visit clear;
the writer never silently removes that relationship. Stay-owned arrivals remain
independent. An existing stay must be active, in the same Trip and unoccupied by
another booking before it can be linked.

The existing operation and resolution ledgers retain v6 originals and decisions.
No parallel conversion proposal ledger or child save operation is introduced.
History originals/results are audit evidence, while the normalized business
relations continue to own current facts. Every conversion appends one complete
before/after event in the same transaction as the business changes.

## Current authority and complete observations

Every conversion requires current reservation and scheduling authority, even
when it leaves the linked stay unchanged. A requested location creation/edit
also requires place authority. Explicit Direct requires Direct for every effect.
Explicit Propose requires each capability to allow Direct or Propose; a denied
Direct attempt never silently becomes a proposal.

Approval uses the actual reviewer's current Direct authority and session. The
original author must still be an active Person and Family member. History records
the applying reviewer rather than impersonating the author. Rejection can resolve
a stale or suspended-author proposal without applying any business changes.

The opening observation includes the full private conversion snapshot digest,
roster, Trip revision, companion and location digests. It covers reservation
metadata, independent calendars/clocks, linked stay/span/arrival/visit, referenced
locations and days, traveler allocations, file links, expenses, payers and shares.
The command locks and rechecks these facts before applying. Any mismatch retains
the original for recovery rather than rebasing it onto new facts.

The writer upgrades the Trip and booking root rows to `FOR UPDATE` before
examining companions, freezing new foreign-key child insertions as well as
existing rows. It locks current venue/link rows and all observed dependencies,
then compares the retained complete observation after the base validator has
acquired calendar, roster and Person locks. It does not compare first and later
substitute a freshly calculated base observation across an unlocked interval.

Private snapshots can contain internal Auth session identifiers and large legacy
numbers. Public context returns controlled existing booking/timing projections,
reference choices, minimal links and opaque digests instead of exporting those
snapshots. Complete context and review reads fail at their bound rather than
truncating. Normal controls stay explicitly disabled.

## Exact transaction permits

The writer calculates complete header and calendar before/after values, then
opens a private transaction-scoped permit. The header permit binds the current
transaction, immutable history original, operation, reservation, Trip, applying
actor/session and both full row images. Only the established revision/update
markers are excluded from header comparison. Calendar permission checks the exact
projected before/after dates. A deferred constraint refuses a permit left open at
commit.

Only three existing compiled guard bodies receive narrow, drift-checked changes:
the timing foundation guard, ordinary timing compatibility guard and immutable
operation grammar dispatch. Historical migration files, all other existing
function bodies and all prior ACLs stay unchanged. Historical writers remain
unable to perform conversions through a raw header change.

The new table has deny-all RLS and no client/service grants. Private helpers fix
the search path and revoke default execution. Public RPCs grant execution only
to authenticated callers and independently validate current private MFA/session,
Person, Family, Trip and capability state. No public role can fabricate a permit.
See [Supabase function guidance](https://supabase.com/docs/guides/database/functions)
and [PostgreSQL locking](https://www.postgresql.org/docs/17/explicit-locking.html).

## Recovery and protocol compatibility

Save retries require the same digest and original session. Same-original
concurrent saves return one retained acknowledgement; competing observations
cannot both apply. An authenticated successor session can inspect the same
Person/user/Family/Trip original, or cancel an unknown attempt, but cannot dispatch
that old session's command. A cancellation tombstone fences later dispatch.

Proposals do not overlay booking, history or child facts. Approval/rejection and
review cancellation use the existing review grammar and resolution recovery.
Lost responses resolve from the retained original decision. New review entry
points refuse older proposal formats; older writers refuse v6 commands. Mixed
queues retain the original proposal protocol and evaluate v6 review authority
against the complete conversion. Recovery reads validate scope before querying a
proposal, including when the requested identity is unavailable.

## Remaining acceptance before rollout

The follow-on [read and transfer contract](booking-conversion-transfer.md)
documents v6 provenance reads, frozen copy edges and filtered portable snapshots.

B02e3c5c must qualify coherent reads, legacy projections, copy/export lineage and
retention/lifecycle behavior with conversion history. B02e3c5d must connect shared
explicit controls and retained journals to these wire contracts. B02e3c5e must
complete remaining coordinated effects and actual desktop/phone form acceptance.
Those steps precede normal admission and B02e4 rollout. Existing files/costs are
preserved and observed here; new file/cost mutations are not admitted by v6.
