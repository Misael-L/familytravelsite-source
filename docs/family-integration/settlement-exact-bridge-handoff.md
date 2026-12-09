# Exact Costs compatibility bridge — B04e local checkpoint

The complete settlement path now publishes an explicitly typed, read-only exact
expense row rather than forcing every financial snapshot into TREK's numeric
`BudgetItem`. Wide source amounts, three-decimal currencies, allocation versions,
refunds and unknown/frozen FX remain intact. All eleven captured cohorts pass the
concrete planner publisher, and later wide/three-decimal cohorts pass retained
payment recovery before retirement. These are local synthetic qualifications;
B04e, whole-App acceptance and production rollout remain incomplete.

## Model and ownership

`BudgetItem` is a client presentation union. `LegacyBudgetItem` retains the
existing numeric TREK wire shape; `ExactBudgetItem` carries decimal-string total,
rate, share and payer amounts plus its canonical checked v3 entry and frozen FX
fact. Canonical persistence and RPC grammars are unchanged. No numeric substitute,
omitted row, rounded source amount or zero placeholder is introduced. Only the
existing qualified complete-settlement read selects the new projection. Earlier
expense-only/offline projection modes retain their numeric refusal boundary.

`projectSettlementExpenses` preserves every canonical expense, Person allocation,
signed payer contribution, original ticket line and checked receipt link. Receipt
scope/active-file validation is shared with the earlier receipt projection.
`assertSettlementCurrentPublication` verifies the entire projected graph against
the complete current expense/payment snapshot. Trip, collection, individual
expense, frozen-FX and payment clocks cannot regress. A state/fact cannot change
at the same individual revision even inside a later collection. Legitimate later
corrections/deletions remain supported. Publication and the existing source,
account, sign-in, Trip, layer, platform, private-session and local-work fences still
precede original retirement.

This is a read model, not another stored ledger. The legacy IndexedDB budget table
and legacy API write result types remain numeric. No IndexedDB schema version,
queue grammar, archive grammar, Supabase relation or backend contract changed.
The full new settlement cohort is not written into that older numeric cache.

## Consumers and exact arithmetic

The actual desktop and phone Costs wrappers keep their exact view. Their linked
booking/place Costs blocks also select a read-only exact list, including retained
receipt names. Booking detail amounts and per-currency booking sums accept the
exact row without converting it to a float. The complete graph still carries all
links needed by deletion warnings and resource reconciliation.

Plan/day totals and PDF totals use BigInt decimal arithmetic for exact rows.
Known recorded FX is converted with the existing canonical integer calculation,
including its target minor unit and specified rounding. Unknown FX, or a frozen
target different from the present Trip currency, leaves an honestly labeled
source-currency amount. A display preference cannot replace the recorded facts.
PDF does not fetch live replacement FX for exact rows. A recorded 1.001 KWD at
1.25000000 USD/KWD legitimately contributes 1.25 USD to a two-decimal target total;
the original 1.001 KWD remains intact in Costs and linked details.

`formatMoney` formats decimal strings by grouping their whole part with Intl
BigInt and inserting the exact fractional digits. String amounts never pass
through `Number`; significant digits beyond the currency catalog's display scale
are retained. Exact signed sums are netted per currency, and mixed exact/numeric
sums refuse. Legacy numeric formatting/calculation stays on its prior path.

## Legacy authoring and event guard

The old Costs ledger, table, helpers and form hook explicitly require numeric
rows. The guard preserves the original array identity to avoid repeated hook
refreshes. Both direct editor surfaces show the standard accessible read-only
dialog for an exact row. Store mutations refuse before optimism, network or
queueing when the exact Costs head is present. New expense/payment authoring and
review admission is still separate work.

Legacy budget events request a complete refresh instead of overwriting the exact
financial head. Numeric member/cache/queue handlers remain confined to numeric
rows. Source/account reset and existing complete-publication boundary behavior
remain in place. Three old phone assertions also failed on an isolated checkout
of the predecessor commit: an unrelated default-balance wait and two stale error
label assumptions. Those test assertions were corrected to inspect the intended
FX row and the current explicit unavailable state; product behavior was preserved.

## Qualification and remaining work

The receipt records the broad Costs/booking/PDF/store regression selection, the
final payment/expense recovery selection, TypeScript, targeted lint, 74 source
checks and unchanged backend carryover. Runs overlap and are not additive. New
checks cover all eleven captured financial cohorts, exact linked displays, signed
and very large decimal sums, mixed-money refusal, direct editor/store guards,
revision/fact regressions and PDF output without live FX. Browser qualification
uses actual desktop/phone Costs and linked blocks plus planner totals on five
synthetic cases per profile. It checks exact linked digits, known/unknown totals,
no unqualified controls, no remote/API requests, viewport fit and last-payment
reachability. Screenshots were inspected.

The tests use captured synthetic fixtures, modeled ancillary reads and isolated
renderer entry points. They do not qualify an authenticated whole App, an exact
compiled release artifact, real services, native payment writes or two real
browser tabs. No source was published, no pending migration was applied, and no
Cloudflare/Supabase service or setting changed. The earlier numeric archive
precision boundary is not claimed to support wide offline capture/reopen.

Next, restore and qualify the complete Costs filters/table/CSV/receipt/detail and
expense/payment authoring/review flows using the exact read model and retained
first dispatch. Then qualify the exact compiled App with real services,
desktop/phone cold recovery, competing tabs, interrupted publication and export
history/capacity before the paired rollout. The managed export cap remains 8 MiB;
no unbounded/paged history is qualified. SQL284, 32 pending financial migrations,
IndexedDB18, archive19 and queue2 are unchanged. TREK v5.2.2 remains deferred.
