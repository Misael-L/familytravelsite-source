# B02c transport route foundation

This is a locally qualified backend and wire-contract foundation. The current
production website remains on its separately recorded release. Native transport
forms, primary request/RPC admission and the booking creation v1 contract are
unchanged.

## Scope

The first route command edits an existing manual transport booking with no clock,
catalog, visit or provider metadata. It carries the complete desired ordered
stops and legs. It does not create a reservation or silently discard travelers,
prices, files, hotel companions, catalog references or temporal facts. Those
operations need their complete contracts before admission.

Supported reservation types are flight, train, bus, car, taxi, bicycle, cruise,
ferry, transit and transport_other. An original with timestamps, endpoint dates,
times/zones, airport/place references, airline references, header companions or
nonempty metadata is refused. An unclassified legacy transport remains
unclassified; saving a manual route does not assign a time zone or calendar date.

## Relational identities

The existing `trip_reservations`, `trip_reservation_endpoints` and
`trip_reservation_legs` remain canonical. A composite foreign key on each leg
endpoint enforces ownership by the same reservation. Application validation
alone cannot provide that guarantee for alternate writers or restore paths.

Endpoint ownership uniqueness is immediate. Stop and leg sequence uniqueness is
deferrable so a command can swap the positions of surviving UUIDs without
deleting/reinserting them. The command checks both sequence constraints before
acknowledging success. Removing an endpoint nulls only its leg reference, while
deleting a reservation retains the existing child cascade semantics.

A private immutable ownership registry binds `(child kind, UUID)` to its original
reservation, including after child deletion. It deliberately has no cascading
foreign key to the live header. Same-owner restoration is allowed; moving an old
UUID into another booking is refused. Backfill preserves existing identities.
Existing invalid cross-reservation references cause the migration to fail
atomically; it does not repair or delete such data automatically. Identities
deleted before registry installation cannot be reconstructed by this backfill.

## Original command and recovery

`get_family_transport_route_context_v1(trip, reservation)` returns the current
Family/Person/user/session scope, Trip revision, opaque canonical route digest,
current save permission and `native_controls: false`.

`save_family_transport_route_v1(command)` accepts `family.transport-route.v1`:

- Distinct original operation and reservation UUIDs, and distinct child UUIDs.
- The unchanged published scope and original observation.
- Two to 64 ordered endpoints, with consecutive zero-based sequences and
  from/stop/to roles.
- Exactly one leg per consecutive endpoint pair, linked by explicit UUIDs.
- Bounded manual names/codes, optional coordinate pairs and leg service text.

The command is bounded to 256 KiB. Unknown companion fields are rejected.
Coordinates retain the canonical eight-decimal storage precision; comparisons
use that precision so equivalent coordinates do not touch Trip revision/audit.

The transaction uses the existing Trip recovery, session, membership and Person
lock order. Execution requires the original session, current MFA and current
Direct reservation authority. Pending reservation proposals prevent a competing
published edit. Stale revisions/digests reject the original without rebasing it.

Immutable private decisions bind actor, Trip and operation UUID to the entire
original request digest. A duplicate committed request returns its original
acknowledgement before checking an obsolete observation. Changed-body reuse and
terminal cancellation conflict. Success requires a fresh canonical read; a
receipt does not replace the current booking projection.

`get_family_transport_route_outcome_v1(command, cancel)` checks the same original.
A successor login for the same authorized actor may inspect or cancel it, without
changing its original session or acquiring execution authority. Outcomes are
unknown, committed or cancelled. Terminal decisions survive header deletion;
current access to the Trip is still required.

## Qualification and next integration

The SQL rehearsal restores only schema and static capability data from a marked
local fixture into a new network-isolated, RAM-only database. It creates synthetic
users and sessions; it does not perform hosted Auth login or real HTTP acceptance.
It checks populated upgrade preservation, forced migration rollback, invalid
legacy ownership refusal, stable route edits, retry/cancellation, authorization,
copy/cascade compatibility and late transactional failures.

Run from the repository with a marked local source and a fresh private directory:

```
python3 supabase/tests/rehearse_transport_routes.py \
  --source-state /private/tmp/marked-local-source-state.json \
  --fixture-dir /private/tmp/fresh-transport-route-rehearsal
```

The qualified `PlannerCohortBookings.openTransportRoute` session now retains the
source-bound original before sending and composes HTTP handling, SDK dispatch,
outcome lookup, retry and cancellation. The ordinary cohort defaults to transport
disabled. Primary website request/RPC admission is unchanged. Native transport
creation and the existing full transport modals are not activated by this batch.

`transportRouteDraft` reads the complete canonical booking snapshot, including
geometry-free stops. Reordering and adding/removing stops preserves the identities
of surviving stops and their outgoing legs. It does not infer an old UUID from an
array position. Clock/catalog-bearing originals are refused intact.

Booking creation and transport route originals use separate namespaces in a
versioned preservation journal at the established metadata key. Legacy booking
entries and their lossless row hashes remain unchanged. Booking-only writes keep
the v1 format; transport work introduces v2. The frozen production b40122d parser
holds v2 opaque and counts it as retained, so this does not introduce an unknown
metadata key that old cleanup could discard. This parser check is not a claim of
complete prior-browser or native-app acceptance.

The current local integration tests use actual Dexie transactions over
`fake-indexeddb` and the actual Axios handler/recovery composition with mocked
SDK responses. These cover lost replies,
cold discovery, cancellation intent, concurrent submissions, account/source/layer
changes, canonical reread failure, export and sign-out retention.

The follow-up schema196 fixture qualifies 17 real GoTrue/TOTP/PostgREST cases and
28 installed-Chrome checks at desktop and phone widths. The actual route
coordinator, Axios handler, SDK, canonical reader, IndexedDB, Web Locks and product
Trip recovery controls run against synthetic local accounts and routes. Lost
responses are discarded only after the real backend responds; other faults block
before send. No successful Auth/Data API response is substituted. Cold reload,
pending cancellation, two-tab retry/cancel and successor-login preservation pass.
The existing schema194 booking HTTP suite and fixture boundary checks are also
rechecked. See `client/tests/browser/transport-route/README.md` for scope and runs.

The browser route form is explicit test composition, not the full native
TransportModal or phone sheet. Default App/primary admission, installed-worker,
physical-device and full transport-form qualification still precede admission.
Complete clock/catalog, creation, linked stay and governance contracts remain
inside B02c; complete booking acceptance remains B02d.
