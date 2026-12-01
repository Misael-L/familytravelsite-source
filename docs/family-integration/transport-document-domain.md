# B02c3b2: manual transport document domain

The local candidate defines a complete manual transport header, explicit catalog
references, stable route children and the B02c3a leg schedule in one typed document.
The private create primitive saves these together and returns the canonical state.
It grants no client execution. B02c3c1 now locally qualifies observed backend
operations and terminal outcomes; see `transport-document-operations.md`. The
primary website adapter and retained recovery are locally qualified under
B02c3c2; explicit legacy conversion and native forms remain B02c3c–e work.

## Model and decisions

The manual type set matches both transport forms: flight, train, bus, car, taxi,
bicycle, cruise, ferry, cable car and other transport. Cable Car was present in
the upstream forms but absent from the Family SQL/type lists. This migration adds
it without changing the interpretation of existing rows. Automated transit needs
its own qualified payload and native integration before baseline transport closure;
manual creation refuses its unrepresented companion data.

A `leg_schedule` header owns title, status, notes, URL and the header booking
reference. Its existing absolute clock, timezone and day projections stay NULL.
Its events own independent date/time/zone/offset facts. Duplicating those facts
on the header would lose multi-zone and partially dated travel intent. Legacy
classifications and ordinary stay/booking clocks keep their previous semantics;
no legacy dates or metadata are interpreted or backfilled.

Each leg now has a nullable bounded `confirmation_code`, separate from carrier,
service number, platform, seat and the header reference. It belongs to that
logical leg, so a new relation would add indirection without a distinct owner or
cardinality. Existing rows gain only NULL. New catalog-FK indexes support source
lifecycle checks without scanning route children.

Endpoint sources are explicit manual, airport or place choices. A carrier is
manual or an explicitly selected airline; only flights admit catalog airlines.
Catalog identities use UUIDs plus an opaque digest of the observed source row.
Labels, codes, coordinates and carrier names remain the chosen display snapshot;
matching text never infers a catalog identity. Upcoming selector integration must
retain the selected UUID and observation instead of flattening them to labels.

Creation validates the full bounded document before inserting, locks the owning
active Trip and selected catalog rows, and appends under the shared Trip lock.
Changed observations fail with a retained-intent conflict; missing or archived
sources cannot become new selections. Catalog row locks hold through the original
transaction. Existing historical references remain readable after archiving.
The canonical read carries current source observations and both Trip and schedule
revisions. The primitive remains private; B02c3c1 now wraps it in a coherent public
RPC. B02c3c2 now integrates the complete website reader; see `transport-document-client.md`.

## Completeness and access

Strict SQL and client grammars reject unknown or missing header/route/schedule
fields, conflicting identities, partial routes, unsaved companions and invalid
clocks. Files, travelers, costs and linked stays are not silently discarded.
Deferred constraints require the normalized header's full ordered route and both
events of every leg. Existing ownership FKs, RLS and classified-record guards
remain in force. Raw client access and private helper execution stay revoked.

The private invoker primitive supplies no Family, session, MFA or user permission
checks. It cannot be called by client roles. B02c3c1 supplies observed backend
fences, authority, normalized edits and immutable terminal outcomes. B02c3c2 now qualifies primary website integration and retained client recovery
without changing an original's meaning. Deliberate legacy conversion remains pending;
the B02c3b2 foundation itself was create-only. The earlier route-only writer refuses a non-NULL leg booking
reference, so an older form cannot overwrite information it cannot represent.
Previously committed originals retain their existing outcome path.

The new canonical shape is not admitted by the old generic booking/stay parser.
The coherent website adapter is now locally qualified in B02c3c2; native authoring
admission remains held for the remaining complete workflow checks.
The B02c3b2 batch added no public authoring RPC. B02c3c1 adds the guarded backend
operations while keeping native controls held; neither batch changes admission.

## Copy and recovery

Copy uses the already qualified explicit booking/leg/day maps and normalized
event cloning. The new per-leg reference resets to NULL, following the existing
proposal policy that clears header confirmation codes. Catalog identities,
chosen snapshots, seats and timing intent remain, including Cable Car. This
migration does not replace the copy function. Reusing a reservation UUID that
already exists or has calendar history fails instead of silently creating a new
original. This guard does not replace an operation receipt or idempotent writer.

## Local qualification

The owned RAM fixture applies the new forward migration after pending migrations
196–198, checks forced migration rollback and exact prior business-value
preservation, then runs the clock, timing-storage and new document suites.
Synthetic real GoTrue/TOTP and PostgREST calls exercise existing calendar/copy and
original-receipt behavior. Returned SQL states are fed through the actual bundled
client parser and compared without stripping fields. The producer/consumer proof
binds source and artifact hashes; it is not browser or public-writer acceptance.

The fixture removes only its owned containers, RAM storage and private environment
files. Existing retained data and hosted services stay unchanged. No hosted
advisor result or production acceptance is claimed.

```sh
python3 supabase/tests/transport_document.py \
  --source-state /private/tmp/family-trek-521-delivery-20261126/s04-local-state.json \
  --fixture-dir /private/tmp/family-transport-document-<fresh-generation>
```

B02c3c1 now locally qualifies complete observed backend create/edit/read and
terminal outcomes. B02c3c2 now qualifies the primary website adapter and retained client recovery.
Next is deliberate legacy conversion under B02c3c3. Linked stays/governance and
lossless desktop/phone form qualification follow. B02 and the baseline remain open; v5.2.2 stays deferred.
