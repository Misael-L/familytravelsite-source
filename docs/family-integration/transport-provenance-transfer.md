# B02c3c3b2: transport copy lineage and portable provenance export

Copies now preserve a protected link to the retained original while keeping the
normal new-proposal semantics. Exports include normalized leg events and a
separately labelled filtered history format. Primary website conversion/recovery,
native forms and full product admission remain separate qualification work. The
later B02c3c3c batch qualifies the website conversion/recovery protocol.

## A new proposal with retained history

The existing copy operation still checks the source and proposer, creates new
booking/child/day identities, keeps route and leg-clock facts, and resets status
and structured header/per-leg confirmation codes. The exact immutable original
is retained once on its owning source Trip. It is not cloned into the new
proposal, where historical booking codes, files and costs could be mistaken for
new booking facts.

A normalized private `transport_copy_origins` row links the new booking to its
immediate source, retained root original and exact copy receipt. An immutable
trigger, owning Trip constraints and a deferred receipt/Family/booking check
prevent retaining an unrelated or partial lineage. No live-booking foreign key
silently deletes history when a copied booking is later deleted. Client roles
have no direct table/helper access; only the established copy operation writes
lineage. A late failure rolls back the entire proposal and receipt.

Copy-of-copy keeps the same root original and records its immediate source
internally. The helper rechecks the current private session, source access and
linked proposal author before retaining lineage. Existing copy receipts replay
without creating another proposal or changing their original result. Deleted
source bookings are not resurrected into a new proposal; their original history
remains retained on the source Trip.

## Read the current copy without exposing its source history

The v3 complete read includes current booking/leg facts, direct conversion
originals and copy lineage from one STABLE content snapshot. Every live booking
has an explicit copy-lineage marker. The client requires the corresponding
lineage, checks its owner/current state and refuses duplicates or omission.

An authorized original reference contains only its owning Trip/booking IDs.
It never embeds the old original, original confirmation codes or private operation
bindings in the copy. If current source access is unavailable, the reference is
null while the retained-history marker remains true. The public reader rechecks
current main and referenced-source authority before returning the snapshot.
Later source access can reveal the reference again. Deleted copied bookings keep
lineage with null current state.

Older v1/v2 reads refuse Trips containing copy lineage; they cannot silently
publish a partial view. Other Trips preserve their existing read behavior. The
qualified website path now adopts v3 through B02c3c3c; see
`transport-conversion-client.md`. Default App/native admission stays separate.

## A portable projection with its own checksum

The existing service export now includes schedule parents, leg events, direct
conversion provenance and copy provenance under its existing active-Trip scope.
The copy export references a root only when that root is inside the same active
export. A source excluded from the export is represented by a null reference.
Private actor/session/receipt bindings are not exported.

Portable original history is deliberately a different format from an exact
private database original. It applies the established protected-field keys plus
explicit credential/session keys recursively to structured objects, including
nested opaque metadata. Ordinary free text is not interpreted as serialized
JSON. Historical attachment links are restricted to the active file inventory;
expense snapshots are restricted to exported current expenses. The policy lists
its protected keys and counts omitted links/expenses.

The filtered PostgreSQL JSON text has its own SHA256 digest, is labelled
`exact_original: false`, and explicitly says the exact original remains in the
database. No unfiltered-original digest is passed off as the portable checksum.
Keeping authoritative text preserves opaque integers/decimals through the export
worker's existing JSON serialization. The client verifies the text digest and
policy and rejects protected keys remaining in structured history. This export
format does not authorize replaying or restoring a live booking.

Recursive filtering refuses excessive depth instead of truncating data. The
existing8MiB artifact bounds remain in force, as do the export worker lease and
artifact-delivery controls. Exact database originals are unchanged by export.

## Qualification and limits

Owned RAM tests use real local Auth/TOTP/PostgREST for copies and complete reads,
and actual SQL export snapshots. They cover reference resets, new child IDs,
copy-of-copy, lost copy replies/retry, concurrency, original/target deletion,
restricted source references, late rollback, private ACLs, filtered opaque
numbers, inventory scope, foreign access and existing lifecycle regressions.
Two former temporary copy/export refusal expectations are replaced with positive
transfer acceptance; earlier evidence retains their historical scope.

The actual producer/client check serializes export snapshots using the same
JSON/TextEncoder sequence as the worker and rechecks every portable text digest,
row count and exported lineage reference. It does not upload an artifact or
qualify a new hosted worker/Storage delivery run. No production or hosted account
changes occur in this batch.

B02c3c3c now qualifies primary website conversion integration and retained original
recovery. Next is linked stays/governance, then complete native forms and B02d
acceptance. TREK v5.2.2
remains deferred.
