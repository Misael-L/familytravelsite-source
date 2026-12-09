# Independent expense planning counts — B04e local foundation

Schema 285 adds a closed planning-count relation and a typed, exact calculation
contract. This is the storage foundation for TREK's Persons/Days and derived
planning estimates. It does not expose an API, enable inline saves or complete
B04e. The website and hosted Supabase are unchanged; TREK v5.2.2 stays deferred.

## Model and tradeoffs

TREK's retained `CostsTable.tsx` stores optional positive whole Persons/Days and
uses them as denominators. They are not the real People/shares in a financial
split, nor are Days necessarily the Trip's calendar duration. The existing
Family expense aggregate has no equivalent fields. Missing assumptions remain
NULL; no counts are inferred from the roster, actual allocations or dates.

Scalar columns on the expense would also be normalized. A separate one-to-one
`public.trip_expense_planning_basis` is preferable here because these assumptions
have an independent edit clock and must not change saved v1 financial state,
command bytes, frozen rates or receipt hashes. The tradeoff is one keyed join
and explicit copy/export/recovery integration in the next delivery work. This
is a fixed relation, not an EAV or untyped metadata bag.

The expense UUID is both primary key and cascading foreign key. The relation
stores nullable positive integer person/day counts, a bigint revision,
last-recorder Person and update time. Integers are bounded by PostgreSQL int4;
the recorder FK has an index. Derived amounts are never stored. The recorder is
optional on erasure; existing financial creator/participant retention rules
remain intact. Trip and expense ownership retain their existing immutable
guards. The new Person-context guard protects planning recorder references.

No row means unspecified counts at planning revision "0". First assignment
creates revision "1". Clearing both counts retains the row and advances its
revision, so A→B→A and set→clear do not recreate an old clock. Equal desired
values at the same revision are a no-op. Direct deletion/truncation of a live
clock and forged revisions are refused. Parent expense deletion cascades the
planning row; a used installation still refuses uninstall afterward. The
planning clock protects the live basis. A future original must additionally
bind the parent financial observation/incarnation and full current scope; this
foundation is not a replay or authorization contract.

## Closed storage and migration behavior

The private reader/writer validate exact fields, positive bounded whole counts,
current expense/Trip and an active same-Family actor. They use the existing Trip
advisory-lock order, compare the observed planning clock and advance the Trip
publication clock when assumptions change. Each planning change advances its
own clock even when the Trip clock coalesces multiple changes in one transaction.
A failed count write restores the basis, Trip clock and first-use marker.
Existing expense values, shares, payers, recorded FX and expense revision remain
unchanged by count edits.

All new routines are private invokers with fixed search paths and revoked
client execution. The relation has forced RLS, an explicit deny policy and no
anon/authenticated/service-role table privileges. RLS and grants are separate
checks, as described in the [Supabase RLS guide](https://supabase.com/docs/guides/database/postgres/row-level-security).
The storage core is not the Family governance/API authorization layer. No
SECURITY DEFINER shortcut, public RPC or client admission is added.

The migration requires the exact schema284 predecessor. Injected failure is
atomic; unused rollback restores the exact prior routine catalog and ledger,
and reapply restores the new catalog. Rollback checks the new routine/trigger
fingerprints and authorities. Once the first write has occurred, even deletion
of all planning rows cannot authorize uninstall; forward recovery is required.
No old migration or financial routine body is rewritten.

## Typed contract and estimates

`expensePlanning.ts` parses owned desired/state values and canonical bigint
revision strings. An unwritten revision cannot carry counts. Editor input
accepts blank or a bounded positive whole decimal integer; it rejects decimal,
exponent, trailing-text and coercion cases instead of truncating them.

Derived per-person/day estimates use saved integer minor units and bigint
arithmetic, including the person×day product. They round half away from zero
at the saved currency precision, preserve wide/signed values and never convert
money to Number or fetch live FX. Missing denominators produce null. As in
TREK, custom/ticket splits hide uniform per-person/per-person-day figures; a
per-day estimate can remain. Estimates do not replace real allocations or
settlement amounts and confer no command authority.

## Verification and limits

Forty real PostgreSQL checks pass on a fresh nonce-owned, bounded-RAM fixture.
Only schema and four static catalog datasets are restored; every Family,
Auth/Person binding and expense used by the tests is synthetic. Existing People
binding helpers create the local accounts; no identity guard is disabled.
The checks include migration failure/rollback/reapply, all three role denials,
indexed FKs, no-op/stale/clear/maximum/overflow behavior, same-transaction ABA,
mid-write rollback, cross-Family refusal, parent immutability, two real competing
SQL writers with one winner, optional recorder erasure and expense cascade.
Database advisors are unchanged. All owned services are stopped afterward.
The SQL/role checks do not qualify an authenticated planning API.

The financial regression selection passes 1,384 tests in 38 backend files;
47 tests in two files concern the new planning contract and captured actual
SQL states. These selections overlap and are not additive. Backend and client
TypeScript, formatting, 74 source-preservation checks and backend carryover
pass. Existing carried-over files, prior additions, all 284 earlier migration
files and publication policy remain exact. The carryover manifest adds only
one new SDK module. No fresh website renderer, compiled whole-App or hosted
service acceptance is claimed in this checkpoint.

## Next delivery work

Add scoped planning reads and observed command/proposal outcomes, retaining the
original parent financial observation plus planning clock. Complete copy,
export and recovery semantics before enabling native/normal or inline controls.
Existing financial originals must retain their exact historical shapes. Then
connect Persons/Days and derived estimates to the table, complete other inline
editing and finish authoring/governance/recovery localization and broader Costs
parity. Full SQL/compiled whole-App/real-service, cold recovery, competing-tab,
interrupted-publication and export history/capacity qualification still precede
paired rollout.

The qualified local target is schema 285 with 33 pending financial migrations.
Hosted schema history is unchanged. IndexedDB18, archive19, queue2, the older
numeric offline precision boundary and managed 8 MiB archive/export cap remain.
No public source publication, hosted migration or deployment occurred. No user
action is needed for the next local work.
