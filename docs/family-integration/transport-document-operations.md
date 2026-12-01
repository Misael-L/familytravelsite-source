# B02c3c1: observed manual transport document operations

This local backend batch adds a complete manual document create/edit protocol,
coherent current-state reads, immutable terminal outcomes and explicit
cancellation. B02c3c2 now locally qualifies the primary website adapter and retained client
recovery; see `transport-document-client.md`. Deliberate legacy conversion, linked
companions and native form admission remain separate qualification steps. No deployed schema or admission flag changes here.

## Original operation and current state

The new versioned command binds a complete B02c3b2 document to a unique operation,
mode, published Trip/Family/user/Person/session scope and original observation.
Creation observes the Trip revision and no existing document. Editing observes
both that revision and a digest of the complete stored header, children and
schedule. Selected catalogs independently carry observed source digests.

The immutable private decision table records the actor, original session, mode,
reservation, request digest and committed receipt or terminal cancellation. Its
primary key is Trip/user/operation. A retry cannot change the document, mode or
scope. A receipt describes the original operation and requires a current read;
it is never substituted for the current booking state. Earlier route-only and
ordinary booking decisions retain their separate namespaces and definitions.

The context RPC returns complete normalized state plus scope and observation in
one transaction. Creation has no target/state; editing has an exact matching
reservation, Trip and revision. The native-controls flag stays false even when
current Direct permission admits the protocol. Unclassified legacy rows do not
silently acquire a new interpretation. The catalog source RPC returns an exact
UUID/digest selection under current Trip access; it exposes no raw catalog row.

## Permission and concurrency boundaries

Public wrappers use the existing private-session requirement, active membership,
linked Person, Trip visibility, original-session fencing and Direct reservation
permission. These are database checks, not claims from client user metadata.
The owning Trip's existing recovery lock serializes create/edit, cancellation and
related calendar/copy work. Current access is checked again after mutation.
Retained reservation draft/request operations block a conflicting direct write.

Outcome lookup and explicit cancellation accept a current sign-in for the same
user/Person/Family/Trip. Execution still requires the original session and current
Direct authority. Losing write authority can therefore leave outcome resolution
available while executing the old command remains forbidden. Suspended members,
revoked sessions, missing MFA and foreign actors do not acquire that access.

Outcome validation checks the bounded original envelope and identities without
re-resolving mutable catalog or itinerary facts. A committed original must remain
recoverable after its selected catalog changes. An unsent stale original must
remain cancellable. The save path checks an existing exact terminal decision
before validating current domain facts; otherwise stale observations conflict.
A single transaction records data and its terminal decision, so a late failure
leaves neither a partial edit nor a success receipt.

## Complete edits and stable ownership

The private edit primitive validates the full document, keeps the header's
`leg_schedule` classification and preserves existing endpoint/leg identities.
Deferred sequence constraints allow complete reordering. Removed legs cascade
only their owned events; the final route/schedule must be complete. Retired child
UUIDs retain their ownership tombstones and cannot become another booking's
children. A different document cannot reuse a live or retired reservation
identity simply by changing its operation ID.

A private permit keyed by PostgreSQL transaction ID and reservation enables only
the complete writer's child/header mutations. Clients cannot insert, read or
execute it; a user-set configuration value is not a permit. A deferred constraint
forbids a permit surviving commit. Existing legacy mutation guards still refuse
classified edits outside the complete operation. The writer validates before
inserting the permit, validates completeness after all edits, then removes it.
Errors roll the entire transaction back. This is an internal capability, not a
new caller-supplied authority claim or a retained workflow state.

Existing children use conditional UPDATE, not INSERT/upsert. The aggregate guard
runs BEFORE INSERT, so an insert that later conflicts would otherwise advance the
Trip revision even when the edit changes nothing. A no-op creates only its new
terminal receipt and preserves all business rows, timestamps and revisions.

New catalog selections require available sources. An archived airport/place or
airline may remain only on its existing logical child with its exact currently
observed identity. The server derives that identity from owned rows; a client
cannot assert that a new selection is historical. A source changed since the
context was read still conflicts. Display snapshots remain explicit, and airline
identity still requires a flight and a chosen carrier name. The creation policy
remains unchanged. Both paths hold source row locks through their transaction.

## API and qualification scope

The local database surface is:

- `get_family_transport_document_context_v1`: coherent create/edit context.
- `get_family_transport_catalog_source_v1`: exact available source observation.
- `save_family_transport_document_v1`: complete observed create/edit operation.
- `get_family_transport_document_outcome_v1`: original status or explicit cancel.

Only authenticated execution is granted to those wrappers. Private invoker
primitives, permit/decision tables and trigger functions remain revoked from
client roles; new private tables also enable RLS. The local checks inspect these
ACLs and exercise real synthetic GoTrue/TOTP and PostgREST sessions. This is not a
managed hosted advisor result or an acceptance claim for the website forms.

The rehearsal first tests migration rollback and preservation of preexisting
business values. It reruns the 111 previous clock/storage/document cases alongside
new operation cases. Actual HTTP contexts, commands, receipts and outcomes are
parsed by the real bundled client schemas and compared without dropping fields.
The owned RAM fixture cleans only its newly created resources.

```sh
python3 supabase/tests/transport_document_operations.py \
  --source-state /private/tmp/family-trek-521-delivery-20261126/s04-local-state.json \
  --fixture-dir /private/tmp/family-transport-document-operations-<fresh-generation>
```

The primary client adapter and retained original-operation recovery are now
locally qualified in B02c3c2. Next is explicit legacy conversion, followed by
complete native form/companion qualification. A backend-only success does not admit transport controls or make
an older website rollback compatible with new normalized rows. Those are release
and product acceptance requirements before production admission.
