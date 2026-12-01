# B02c3c3a: private transport conversion foundation

This foundation implements explicit conversion of a legacy manual transport
booking into the normalized document through a private invoker primitive with no
client execution. B02c3c3b1 now supplies the observed backend lifecycle and coherent
provenance reads; see `transport-conversion-operations.md`. B02c3c3b2 locally
qualifies copy lineage and portable exports; see `transport-provenance-transfer.md`.
B02c3c3c now qualifies retained website conversion recovery; native controls and
default App admission remain separate.

## Preserve the original, model the new interpretation

An immutable `family_auth.transport_conversion_originals` row stores the exact
legacy reservation, ordered endpoint and leg rows, independent calendar row,
attachment links, expense rows and stay links. The bounded versioned snapshot
preserves unknown metadata and row fields, raw civil clocks, timestamps and
catalog identities. PostgreSQL hashes its canonical JSONB representation. The
client treats this as provenance rather than guessing a hash from JavaScript's
different JSON serialization. Reads also retain PostgreSQL's exact original JSON
text. That string preserves opaque integers/decimals beyond JavaScript precision;
the parsed object is a convenience view. Actual producer binding verifies the
text digest and the client checks that the view represents the same snapshot.

The original is a historical record, not a second editable transport model.
Existing normalized relations remain the source of current booking data. The
record also preserves the initial explicit document and the interpretation note,
so a later edit can be distinguished from the conversion itself. A private read
returns original, initial interpretation and current state separately; after live
booking deletion, the current state is null and the original remains available.

The provenance relation has RLS, no client grants, an index by Trip and an
immutable-row trigger. It references the owning Trip but deliberately has no
foreign key that would erase it when the live booking is deleted. It contains no
public authoring capability or user/session permission decision. An observed
public operation must supply those checks before wrapping the private primitive.

## Deliberate, bounded conversion

The caller supplies the complete normalized document, the observed Trip revision
and legacy snapshot digest, and a nonempty bounded interpretation note. The
primitive does not construct dates, offsets, catalog identities or route geometry
from names, metadata or endpoint clocks. For example, an old endpoint clock and a
new explicit unknown-time event remain separately recorded facts; the application
must show that choice and the original before admitting the conversion UI.

Conversion preserves the reservation identity and header, ordered child
identities, route snapshots, per-leg references, seats and catalog choices. A
header or route change must be a separate edit. Existing archived sources can
remain only on their original child. Ambiguous dual catalog identities,
automated transit, already classified schedules and linked header/stay companions
are refused. The companion cases need the later complete companion protocol.

The primitive locks the owning Trip and booking, then route and independent
companion rows. It compares the complete observation before writing. Conversion
inserts the immutable original, clears the old active header/endpoint clock fields
and independent header dates, and saves the supplied normalized schedule in one
transaction. The old dates and clocks remain exact in the original. File and
expense links retain their identities and active rows. Failures roll back both
provenance and current state.

The established timing guard is changed only after its exact prior body matches
the reviewed hash. Its exception requires a transaction-only private capability
and the exact original header already in the immutable record. Client flags, a
capability without that original, and clearing the classification to null cannot
perform the transition. The capability must end inside the operation; a deferred
constraint refuses retaining it at commit.

This private primitive deliberately refuses stale observations and repeated
conversion. It is not an idempotent public command. B02c3c3b1 now wraps it in a separate
observed original-operation protocol with authorized retries and immutable
terminal outcomes; native and primary website admission remain held.

## Qualification boundary

The local synthetic rehearsal exercises conversion, original retention after
edits/deletion, same-original concurrency, unsupported companion refusal, stale
header/endpoint/cost observations, catalog changes, independent calendar facts,
clock errors, late failures, private ACLs and migration rollback. Earlier
transport timing/document/HTTP regressions run in the same owned RAM fixture.
Actual SQL-produced snapshots and conversion states pass the client contract
without dropping raw fields.

This is not default-App, browser-form, service-worker, official-app, publication
or production acceptance. The later B02c3c3b2 backend aggregate now carries complete
provenance and copy lineage, and portable export has a separate filtered policy.
B02c3c3c qualifies the website conversion/recovery protocol. Native controls and
default App admission still precede production acceptance.
No hosted database, account, Edge Function or Cloudflare version changes here.

B02c3c3b1 qualifies the observed backend lifecycle; B02c3c3b2 qualifies complete
V3 reads, copy lineage and portable export. B02c3c3c now qualifies retained website
conversion integration/recovery; see `transport-conversion-client.md`. Linked stays
and governance are next, then native form qualification. B02 and the
baseline remain open. The upstream upgrade stays deferred.
