# B04b2 — governed observed expense commands

This unit adds a closed command layer around B04b1's exact aggregate storage.
Schema255 is a local candidate; production remains at252. B04b3 must integrate
and qualify the real callers before any application admission or deployment.

## Contracts

A command supplies a complete original: actor/Family/Trip/person/session scope,
operation and expense identities, create/replace/delete action, Direct/Propose
publication, exact desired aggregate and an observation of its dependencies.
Money and the independent expense revision use decimal strings. The Trip revision
retains its existing bounded JSON-number contract. Validators reject extra,
missing, untyped and unsupported fields rather than rebuilding an intent.

Context reads and commands acquire the existing recovery/Trip and current
private-session locks. Saves, reviews and cancellations share one actor/operation
advisory namespace across Trips. Actual Auth session state, MFA assurance,
active Family membership, linked Person and `trip.costs.manage` determine access.
Editable user metadata supplies no authority. Operations are rechecked before
recording their immutable acceptance and audit event.

Observations cover the complete expense aggregate, historical and current
catalog currency precision, Trip base currency, linked active same-Trip booking
and lifecycle, and pending proposals for that expense. A changed dependency
requires reconciliation; the server does not silently refresh the observation.
Creation is distinct from replacement. A published/reserved expense identity
cannot be recycled after deletion, including on another Trip. A cancelled
unknown operation does not reserve an expense identity.

`family_auth.expense_command_intents_v1` preserves each complete original,
SHA256, original session and acceptance receipt. Its actor/operation uniqueness
covers both saves and reviews. `expense_command_resolutions_v1` gives a proposed
original at most one final review or withdrawal. Historical expense references
are intentionally not foreign keys to the live header: deleting a live expense
must not delete its recovery record. Actor, Family and Trip references restrict
hard deletion and retain financial attribution.

An exact retry returns its recorded acceptance without applying it again, even
after later replacement or deletion. An active successor session may inspect or
cancel the original, but cannot dispatch a request bound to its predecessor.
Unknown cancellation is terminal for that operation. Recovering a proposed
operation resolves its current final outcome; retrying submission returns its
original acceptance, so callers must use the outcome and current-state readers.

Direct publication commits money, acceptance and one command audit atomically.
Semantic no-ops preserve business rows and revisions while recording acceptance.
A proposal commits no money. Approval applies the exact submitted original with
current reviewer authority and the author's retained Person attribution. The
source author must remain active, linked and unbanned; approval does not require
or impersonate the author's old session. Stale proposals can be rejected or
withdrawn, but never silently rebased. Review details omit the author's private
Auth scope; the server's original hash binds the business intent.

Receipt-binding triggers refuse an unperformed write or a final resolution
without its exact committed review. Immutable-ledger triggers refuse subsequent
update/delete. Both private ledgers have restrictive RLS, no application table
grants, and no PUBLIC/anon/authenticated/service-role function admission. All
23 new functions remain closed. Context and proposal readers explicitly report
native controls/dispatch disabled.

## Independent aggregate revision

Inspection found that the inherited Trip root trigger advances once per
database transaction, not once per command. It therefore cannot detect every
same-transaction expense change. Schema255 adds an expense-specific positive
bigint revision; the command state serializes it as a string and includes it in
the observed aggregate hash.

Header writes advance the revision. Share, payer, item and item-assignment writes
advance their parent; moving a component advances both parents in UUID order.
A revision can advance by several steps during one complete replacement. It is
a monotonic concurrency token, not a count of user actions. The writer cannot
supply an arbitrary next revision, overflow is refused, and a rolled-back write
also rolls back the clock. Returning from A to B to A cannot revive an old
observed request. This changes no qualified253/254 routine definition.

## Recovery and release boundaries

The rehearsal uses a fresh bounded-RAM, network-isolated PostgreSQL17 restore of
the verified backup, then replays the exact252,253 and254 migrations/receipts.
All modeled Auth identities and claims are fresh synthetic fixtures inside one
rolled-back transaction. No real GoTrue tokens or HTTP flows are qualified by
these SQL tests. A separate connection holds the exact actor/operation advisory
key while the command waits, verifying that Trip scope precedes that wait.

The full profile checks original data, duplicate multiplicity, sequences, roles
and configurations before/after migration failure, successful application,
behavior tests and unused rollback. Restore uses fixture administrative
membership grantors rather than reproducing the original grantor identity. It also checks that grants, dependent
objects and first use prevent inappropriate rollback. Failed and development
runs remain unpromoted; `--development` always emits `complete:false` and cannot
serve as recovery acceptance. The final full profile passed 87 SQL checks, the actual operation-lock wait,
original preservation across all stages, injected migration/audit failures and
exact unused rollback. All 1,224 predecessor functions remained unchanged. The
fixture was removed. Results are recorded in
`evidence/trek-521/b04b2-expense-commands.json`.

The backup predates the live normal-cleanup scheduler; this rehearsal does not
reproduce or qualify that scheduler or a managed-platform restore. Consumed
cleanup/release owners and retained original databases remain untouched.

## Remaining work

B04b3 must consolidate actual expense SDK/coherent-read/cache paths, preserve
exact money and allocation versions, bind pending originals through native
recovery, and qualify all Trip-copy and generic booking/proposal callers. The
new schema deliberately keeps existing writers closed until that work passes.
B04c–e still cover receipts/retention, recorded FX provenance, payments and
settlement, boundary-size performance, complete desktop/phone and real-service
flows, and a paired release. Neither this unit nor its SQL test count qualifies
the full expense product. TREK v5.2.2 remains deferred.
