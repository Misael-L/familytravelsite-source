# B04b3b2 — exact expense readers and saved Trip v5

The actual Family repository and coherent planner bundle now select the closed
schema256 expense snapshot in the isolated read qualification build. This is a
local client qualification, not an application/API grant or production rollout.
Production remains schema252 and Cloudflare ba5c7ff6. No migration, hosted Auth,
Storage, QA account, Cloudflare setting or published source changed in this unit.

## Reader and ownership

`createFamilyExpenseReader` calls `get_family_expense_snapshot_v1` through the
existing signed-in browser client. It wraps the shared exact snapshot reader,
checks current source, Family/person/user, Trip/layer, Auth session, native read
session and selected Trip on both success and error, and retains the repository
invalidation fence through projection. It coalesces only current-owner in-flight
reads. Completed promises are retired; there is no persistent online money cache
or fallback to legacy tables, empty lists, another server or a previous response.

`FamilyFrontendRepository.expenseList` selects it only when
`VITE_FAMILY_EXPENSE_READ_QUALIFICATION=local-v5` and the configured Supabase origin
is exactly `http://127.0.0.1:58071`. This marker is a local test selection, not an
SQL grant or proof of a running service at that port. Hosted/default builds keep
their existing behavior. The actual coherent bundle uses the same reader and
reads only non-financial ancillary tables. The SDK's historical numeric functions
remain for the unchanged default legacy read path and gated legacy mutations;
they are not invoked in the selected exact path.

## One canonical saved financial representation

`family.offline-trip.v5` adds one validated expense snapshot to the canonical v4
planner/booking/stay core. Saved companions omit expenses/shares/payers. Temporary
decimal-string compatibility rows exist only for the existing relation/date and
identity validators. The serialized generation retains bigint strings, nullable
equal-share membership, effective allocated shares, payer contributions, currency
code and historical precision, recorded rate text, allocation version, normalized
items/participants, reservation references, expense revisions, collection revision
and six-digit creation instants. No float conversion or secondary financial copy
is stored.

The expense cohort is one SQL snapshot. Its Trip revision, currency and owner
must match the separately read canonical core/header; the capture also requires
the same opening Auth session. This does not claim that independent requests use
one MVCC snapshot. Digests, manifests, identity bindings, exact component counts,
expense revisions, collection clock and the immutable cache ownership/head are
verified. Failed captures preserve the prior complete generation. A refusal
observed after commit retracts only that exact newly committed generation. The
actual coherent UI loader preflights expense display before capture replacement,
so an unsupported numeric/allocator view preserves the previous usable head.

The existing cache transaction and account/Trip owner generations store v5 with
no IndexedDB schema change. The explicit v5 cold reader keeps the original queue,
account/source/head and 15-minute/monotonic-clock fences. Legacy parsers/readers
reject v5; older saved formats are preserved, not reinterpreted or migrated.
The local v5 session is read only. It does not install public-image/private-file
preparation or any writer. Private financial snapshot metadata is removed before
publishing generic native UI store fields.

## Display boundary and remaining work

The current BudgetItem model uses numbers and its ledger splits in hundredths.
Projection permits only safe integer minor amounts that round-trip at their
historical precision and can be represented by that existing hundredths model.
It refuses larger amounts, sub-hundredth values, rates losing recorded precision,
and equal allocations differing from the native allocator. Canonical saved values
remain exact even when their UI projection is unsupported; a refusal never
silently rounds, truncates, fabricates an empty list or relabels equal shares as
custom. Ticket participant IDs remain original people, including former travelers.
Refund paid flags use signed actual payer/effective-share amounts, so an unpaid
refund is not marked paid merely because zero exceeds a negative obligation.

B04c–e must replace/qualify the full expense display/editor, receipts, FX and
settlement calculations before hosted admission. B04b3c is in progress: the [retained original runtime](expense-original-runtime-handoff.md)
is locally qualified. Database/reviewer cross-callers, archive recovery and
authenticated native wiring remain. Reconcile the inherited config-origin provenance mismatch before the
paired release; do not disable its guard. Real GoTrue/PostgREST, restored-service
and browser product qualification are still required; synthetic fixtures and
fake IndexedDB checks do not establish those results. TREK v5.2.2 remains deferred.

## Validation

See `evidence/trek-521/b04b3b2-expense-readers-offline-v5.json` for the exact source
hashes and accepted local test results. The existing SQL256 proof is unchanged;
this unit neither edits nor replays the sealed financial migrations. Source
publication boundaries and original backend carryover remain checked separately.
