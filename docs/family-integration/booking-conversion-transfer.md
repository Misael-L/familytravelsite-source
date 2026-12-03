# Booking conversion reads, copy lineage and portable history

B02e3c5c completes the read and transfer contracts for the
[observed conversion writer](observed-booking-conversions.md). This candidate
remains local. Shared controls/journals and actual full-form browser acceptance
still precede normal admission and deployment.

## Current facts and history have separate owners

The v6 complete planner read returns the established current booking, clock,
venue, stay, calendar and traveler facts under the existing aggregate Trip lock.
It adds a controlled registry for every live booking and for deleted bookings
with retained conversion history or copy lineage. Events expose their operation,
sequence, direction, reason, applying Person and time. They never expose private
snapshots, Auth/session bindings, copy receipts or unknown legacy metadata.

Each live record carries its local conversion count and copy-retention marker.
The registry has an explicit entry count. Client validation refuses missing or
duplicate records/events, unsorted identities, incomplete sequences, mismatched
active/deleted state and inconsistent markers. The full result fails at its
bound instead of truncating historical entries.

V1–V5 keep their historical projection contracts. V6 is required for complete
conversion provenance and classified hotel clocks. The ordinary clock validator
keeps its older refusal by default; only the explicit v6 path enables hotel
clocks, preserving exact microseconds and the independent stay calendar/guidance.
Hotel venue/stay validation remains mandatory. Read-only markers are removed
before comparing the raw linked booking or constructing an observed save.
The normal read-profile selector is unchanged until shared UI qualification.

## Copies preserve a frozen audit edge, not a fabricated conversion

The existing Trip copy operation still creates new Trip, booking, day, location,
stay and visit identities. Status and confirmation references retain the existing
new-proposal reset semantics. Historical vendor metadata, credentials, file links
and old expenses must not be restored as new booking facts through audit data.

`booking_conversion_copy_origins_v1` stores one immutable edge for a copied
reservation that has local conversion history or inherited copy lineage. The
edge identifies the immediate source, its last local conversion at copy time,
and its existing copy edge when present. This handles a copy that later converts
and is copied again: both its inherited lineage and its new local history remain
distinguishable. Later source conversions do not rewrite an earlier copy boundary.

Cloning snapshot JSON would duplicate source-specific facts. Flattening to one
root would lose intervening conversion boundaries. The immediate normalized edge
preserves causality without recursively expanding historical snapshots in every
current read. Original events remain immutable on their owning Trip.

Composite Family/Trip foreign keys, a source-event foreign key, the optional
parent edge, exact deferred copy-receipt validation and supporting indexes protect
ownership and atomicity. RLS denies client/service table access; the existing
authorized copy operation is the sole public path that writes an edge. A late
edge failure rolls back the whole copy and receipt. Existing receipts replay
unchanged without adding another copy or capturing a later history boundary.

No foreign key to a live booking silently deletes lineage. Deleting a source
booking does not resurrect it in a later copy. Deleting a copied booking retains
the edge and reserves that identity against reuse. Existing Trash/Restore works
with history intact. Unqualified hard deletion of audit-owning Trips remains
restricted; this batch introduces no history purge or retention bypass.

Public references require current access to the immediate source Trip. When that
source is unavailable, the reference is null and the retained-source marker stays
true. Neither its identifiers nor its old snapshots leak into the current copy.

## Portable data is explicitly filtered and separately checksummed

The existing Family service export adds conversion events and copy edges under
its existing active-Trip inventory. An edge names its source only when that source
is also inside the export. Internal actor-user/session, transaction and receipt
bindings are excluded.

Each event contains separately labelled before/after PostgreSQL JSON text,
filtered through the established recursive protected-field policy. Its digest
authenticates that filtered text. `exact_original: false` and
`original_retained_in_database: true` prevent confusing portable data with exact
private evidence. Existing private snapshots and digests are never rewritten.

Historical file links are restricted to the active exported file inventory.
Expenses are restricted to exported current expenses, and payer/share rows are
restricted to those retained expense IDs. Omission counts make those policies
explicit. Structured protected keys are filtered recursively; ordinary free text
is not interpreted as encoded JSON. Excessive depth or artifact size fails closed.

The client verifies text digests, ownership, direction, policy completeness,
protected-key absence and allocation inventory. It retains the authoritative text
through the export worker's JSON/TextEncoder sequence, preserving integers above
JavaScript's safe range and timestamp microseconds. Parsing for structural checks
does not authorize rewriting that text or replaying it as a live booking.

No source publication, hosted migration, account reactivation or new Storage
artifact delivery is part of this local qualification.
