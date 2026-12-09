# Expense removal controls — B04e local checkpoint

The exact Family Costs view now provides Remove from expense lists, category
tables and expense details. The owned dialog supports direct removal and removal
proposals according to the authenticated context. A separate review precedes
confirmation. Existing expense proposal review remains reachable when deletion
is admitted independently of editing. This is a local baseline candidate;
B04e and the paired rollout remain incomplete, and TREK v5.2.2 stays deferred.

## Explicit admission and ownership

`VITE_FAMILY_COSTS_EXPENSE_DELETE_QUALIFICATION=local-exact-v1` requires the
existing local complete settlement read, FX recovery and web qualifications.
Read and expense-edit flags alone never enable deletion. The existing typed
expense workspace supplies the new deleteForm port; ordinary production/native
startup remains unchanged. Observed outer API admission and direct/propose
permission are checked on opening and again during review. Payload admission
and server observation hashes keep their existing versioned meanings.

The entry captures the current controller, source-owned read session, Trip and
complete exact financial head. The selected removal session checks the saved
expense state, FX fact, receipt associations, scope and Trip revision against a
fresh context. It also rejects a changed financial head before confirmation,
including a head change between the click and deferred dispatch. Private-session
end, source/account/controller changes and Trip retirement close the owned
workspace. Its own publication pause preserves the mounted original request.

The review prepares one frozen original with one operation UUID and performs no
business write. Confirmation starts one promise and uses the existing FX
command engine and exclusive original retention. Repeated clicks or a changed
publication choice cannot replace the captured original. A failed review must
be closed and reopened. Unknown or failed confirmation stays held for Trip
recovery, while cancelled/rejected results are distinct from confirmed removal.

## Product behavior and preservation

The shared desktop/phone dialog shows the exact saved amount, source currency,
saved date, recorded conversion, receipt-link count and booking preservation.
Amounts remain decimal strings with recorded precision; no live FX lookup or
numeric legacy delete writer is introduced. Proposal-only callers cannot choose
direct removal. A proposal keeps the saved expense and its receipt associations
until an approved removal is confirmed.

Direct removal removes the expense aggregate, its allocations, FX fact and
receipt associations through the existing observed-delete contract. Original
receipt files, unrelated expenses, linked bookings and recorded payments remain
saved. Complete publication refreshes balances before the original request is
retired. If the financial refresh drops recorded payments, publication is
refused and the original stays retained. A lost reply or failed Files refresh
recovers the same original result without a second delete dispatch.

## Verification and qualification limits

The broad selection passes 2,526 client tests in 95 files. The final focused run
passes 74 tests in three files, including the final receipt-bearing deletion
cases. Runs overlap and are not additive. The new session selection covers
permission refusal, stale scope/state/FX/receipts/Trip revision, financial-head
changes before and after the click, frozen request identity, repeated actions,
private retirement and unknown/cancelled/rejected results. Component tests cover
the actual Costs entry and list/table/detail wiring with a modeled workspace.

Six new full-cohort cases use real typed SDKs, the source-owned IndexedDB queue
and journal, existing command/recovery engine, owned form port and complete
publisher. They exercise direct removal, proposals, lost reply recovery, failed
refresh recovery, missing-payment refusal and stale-head refusal. Receipt links
are present before removal, original file rows are preserved and payment rows
remain checked. RPC/context/acknowledgment fixtures and ancillary complete
planner reads are synthetic/modeled. These are not new SQL or hosted-service
acceptance tests.

Twelve new browser cases exercise the actual Costs entry, list/table/details and
shared removal dialog on desktop and phone. Direct/proposal confirmation, exact
wide/three-decimal saved amounts, uncertain outcomes, private end, viewport width
and confirmation reachability pass. The ten default read-only renderer cases
also pass. Screenshots are inspected. Renderers use a synthetic source owner and
modeled workspace/status-only results, accept no remote/API requests or uncaught
errors, and qualify no durable financial write or whole-App/Auth/RLS behavior.
Client TypeScript, targeted lint with zero errors, 74 source-preservation checks
and unchanged backend carryover are recorded in the checkpoint receipt.

## Remaining delivery work

Payment/settlement proposal and governance controls come next, followed by
remaining inline-table/preference, localization and broader Costs parity.
Existing-edit/new-control SQL acceptance, exact compiled whole-App flows with
real services, desktop/phone cold recovery, competing real tabs, interrupted
publication and export history/capacity remain before the paired rollout.
The older numeric offline precision boundary and 8 MiB managed archive/export
cap remain; small fixtures do not qualify unbounded or paged retained history.

SQL284, 32 pending financial migrations, IndexedDB18, archive19 and queue2 are
unchanged. No source publication, migration, hosted setting change or deployment
was performed. Hosted production state was not newly inspected. No user action
is needed for the next local work.
