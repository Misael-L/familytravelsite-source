# B04b3b1 — complete published expense snapshot

This first part supplies the database snapshot and its shared parser/reader.
The follow-up actual readers and saved Trip v5 are locally qualified in
[B04b3b2](expense-readers-handoff.md); command/cross-caller and product admission
remain later gates. Production remains at schema252; schema256 is local.
No hosted SQL, source publication, API grant or UI admission is included.

## Data and concurrency model

`public.get_family_expense_snapshot_v1(uuid)` returns one complete JSON value,
with current actor/Family/Trip/person/session scope, Trip revision, an independent
collection revision, nullable Trip currency, exact component counts and every
published expense aggregate. Each entry carries its original creation instant
as a UTC timestamp with six fractional digits. Civil expense dates remain dates
or null. Payment/settlement and receipt-file workflows remain B04c–d.

The canonical amounts and individual expense revisions are the qualified255
string representations. Historical currency precision and allocation versions,
server-computed effective shares, explicit payer contributions, normalized ticket
items and assignments are retained. There is no JSON float conversion, implicit
FX calculation or cross-currency total. The existing amount columns and all
predecessor routine definitions remain unchanged.

`family_auth.trip_expense_versions_v1` is a private generation clock, not another
writable copy of financial values. It is keyed by Trip, with an indexed foreign
key. Existing collections begin at zero; a new empty collection reads as zero
without inserting housekeeping data. Header writes advance the clock; existing
schema255 component triggers also advance their header, so child-only changes
are covered. Deleting the final expense retains a positive generation. A->B->A
and collection-membership changes cannot revive an old generation even when the
inherited Trip root coalesces its writes within one transaction.

A generation cannot be rewound, deleted while its Trip exists, or truncated.
Financial identities cannot be reassigned. Statement guards also refuse TRUNCATE
on the five financial relations, since that operation does not fire row-delete
triggers. See [PostgreSQL trigger behavior](https://www.postgresql.org/docs/17/trigger-definition.html).
The closed unused rollback removes only this new generation and refuses financial
use, API grants, dependent objects or a later migration.

The reader takes the existing recovery/Trip lock before counting or constructing
states. Qualified financial writers use that same root. It validates each full
aggregate and rechecks current assurance/scope before returning data. Read
identity includes the Trip revision, collection revision and returned currency;
a parent currency change need not advance the expense-only clock. Reads do
not append audit rows or create/advance clocks. This is one protected expense
cohort; it does not claim that unrelated frontend requests share an MVCC snapshot.

## Authorization, completeness and limits

The public wrapper is a closed definer with an empty search path; its private
reader and trigger functions are invokers with explicit catalog paths. Stored
Auth session/MFA state, active Family membership, linked Person and active Trip
access are required. A child can read allowed published costs without Direct
write authority; editable user metadata grants no access to another Family.

The counter has RLS and no application privileges. PUBLIC, anon, authenticated
and service_role execution grants are closed on all four new functions. The
response explicitly reports commands/native controls false. A complete empty
collection is different from an unavailable request; errors never become empty
lists or partially returned arrays.

Bounds are 10,000 headers, 20,000 total financial component rows, four MiB of
preflight row material and eight MiB of serialized output. Counts cover headers,
shares, payers, items and item assignments. Exceeding a bound refuses the read;
there is no cursor or silently truncated result. Non-finite timestamps, BC dates
and years outside the supported ISO range require reconciliation rather than
being reformatted into a different instant.

The shared `expenseSnapshot.ts` parser checks exact shape, unique canonical
ordering, all component counts, exact state/amount types, timestamp format,
scope and closed write admission. Its reader has an explicitly supplied port;
there is no default RPC, raw-table, cache, alternate-server or empty-result
fallback. Account/source/Trip/person/session/surface fences run on successful
and failed requests. Returned snapshots are deeply frozen.

## Qualification and boundaries

The rehearsal restores the verified backup in a new bounded-RAM, network-isolated
PostgreSQL17 fixture and replays the sealed252–255 sources. It checks injected
migration failure, snapshot behavior, an actual recovery-lock wait, the unchanged
255 command suite, original-data preservation and exact unused rollback. Its
SDK tests consume actual captured SQL output. All Auth and financial fixtures
are synthetic and rolled back; the published reference contains no restored
business record or real token. The final profile passes42 snapshot SQL checks,87 unchanged command checks and34
SDK/wire checks. All321 original projections/306109 rows and1247 predecessor
routines remain exact through migration failure, successful application,
behavior tests and unused rollback. The731 backend tests,49 publication checks,
three carryover delta checks and configured backend TypeScript check pass. The
final evidence records the exact source and capture hashes. Development/failed runs remain unpromoted.

The isolated role model does not reproduce original membership grantor identity
or prove a managed-platform restore. The backup predates the live cleanup
scheduler, which is neither reproduced nor modified here. Real GoTrue/HTTP,
maximum accepted-size performance and complete UI behavior remain later gates.
Use the pinned CLI from `scripts/backend/release231_runtime.py`, rather than an
unversioned PATH binary, for this repository's qualified migration workflow.

The inherited config-origin provenance mismatch is unchanged. Reconcile that
forward configuration provenance before release; do not disable the origin
guard. It does not prevent local snapshot preparation.

## B04b3b2 — actual online and offline integration

1. Replace the multipart numeric `listTripExpenses` path with the qualified
   snapshot transport/contract, then update `repository.expenseList` and its
   session/revision cache ownership. Do not install a live default against252 or
   the closed256 API before admission is qualified.
2. Introduce an explicit successor to the existing offline format. Preserve old
   envelopes without reinterpreting them. Store this exact financial snapshot
   once; do not add another independently writable set of numeric companions.
3. Bind expense scope and Trip revision to the captured planner/booking core, or
   reject the changed capture. Update complete-trip revision vectors, hashes,
   bindings, relations, capture, storage, projection and cold-read validation.
   Independent requests must not be labeled one database snapshot.
4. Preserve equal-split membership as membership and use `effective_minor` for
   derived comparisons. Do not replace null membership with custom amounts or
   recalculate legacy remainder ownership. Retain archived/former Person IDs.
5. Preserve canonical exact values even where the old numeric presentation
   cannot represent them. Such projections must be qualified explicitly; they
   cannot round, discard fields or silently fall back. Exact editors/ledger math
   and recorded FX/payment behavior remain B04c–e before write admission.

B04b3c still connects actual mutations/reviews/native original recovery and
qualifies Trip copy plus generic booking/proposal callers. The full expense
product is unfinished. TREK v5.2.2 remains deferred.
