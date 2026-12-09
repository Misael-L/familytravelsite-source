# Complete settlement publisher and Costs reader — B04e local checkpoint

This checkpoint connects the complete expense/payment snapshot to the ordinary
planner cohort and its concrete retained-payment recovery publisher. Desktop and
phone Costs wrappers now have a read-only exact view, qualified with synthetic
fixtures and an isolated real browser renderer. B04e is still in progress. No
source publication, database migration, hosted setting, Edge deployment or
Cloudflare activation is part of this checkpoint. TREK v5.2.2 remains deferred.

## Read and publication path

`createFamilySettlementReader` uses the existing typed
`get_family_settlement_snapshot_v1` endpoint once per observation. It retains the
complete `family.settlement-snapshot.v1` plus its v3 expense companion; no endpoint,
SQL object, ledger row or wire version is introduced. It reuses the established
source/account, actual sign-in, Family/Person, Trip/layer, registry, private-session,
view, platform and abort fences. The temporary v1 receipt shape is used only for
the established read/ownership contract, never for the Costs display.

The new read capability requires the existing complete planner and Files read
configuration plus all three local flags below and the existing local Supabase
URL `http://127.0.0.1:58071`:

- `VITE_FAMILY_EXPENSE_READ_QUALIFICATION=local-v5`
- `VITE_FAMILY_PAYMENT_RECOVERY_QUALIFICATION=local-original-v1`
- `VITE_FAMILY_SETTLEMENT_READ_QUALIFICATION=local-complete-v1`

This capability remains independent of new expense/payment command qualification.
Closing new writes does not prevent reading the current result of an existing
original. The gate does not grant SQL privileges or normal/native payment writes;
it refuses a production URL. Existing startup composition remains unchanged when
it is closed. Pending local commands, imports and uploads still block normal
financial refreshes. Only the separately checked exact retained original receives
the existing narrow recovery exemption.

`prepareFamilyCosts` carries the parsed full snapshot and a Person-based display
roster alongside the complete planner bundle. Current roster names are resolved
through the same scoped identity registry. Historical payers, shares, item People
and payment endpoints remain included when their names are unavailable. Honest
Traveler placeholders replace missing names; Auth identifiers are never names.

`PlannerCohortReads` supplies the concrete prepared publisher to startup payment
recovery. It checks complete scope, Trip and collection clocks, current expense
companion, receipt/FX/native projection, roster and payment state. States at the
same payment generation must match; later legitimate correction/deletion is
allowed without revision regression. Successful publication updates `familyCosts`
with the complete planner before the retained original may retire. Missing,
partial, stale or failed publication preserves the original. Changes to the
financial head invalidate an older boundary. Reset and older/no-finance bundles
clear the head with the existing private Trip state.

## Desktop and phone view

Both actual Costs wrappers select `FamilyCostsView` when a complete financial head
exists. This branch does not start the old ledger or fetch live FX. It parses the
saved snapshot and uses exact minor-unit strings and frozen conversion details to
show Expenses, Planned, Funded, Payments, balances, suggested transfers, original
expenses and saved payments. Unknown currency/conversion facts produce an honest
unavailable summary while the original rows stay visible. Missing names do not
erase historical balances. The view checks the current Trip UUID and calendar
revision before rendering.

This local view is read only. Phone shell actions for unqualified expense, scan
and CSV flows are hidden in this branch. The normal phone tab scroller provides
header/dock clearance, and the browser check scrolls to the last payment. Existing
legacy Costs stays on its prior branch when no complete financial head exists.
Filters/table/CSV/receipt/detail/editor/review parity is not declared complete.

## Material remaining precision boundary

The exact reader, financial head and isolated Costs renderer preserve wide and
three-decimal values. The *complete planner* still prepares the existing numeric
`BudgetItem` compatibility projection for older linked displays. That projection
refuses values it cannot represent faithfully before full publication. It has
not been bypassed: unsupported totals are never rounded, omitted or replaced
with zeros. A recovery encountering this refusal retains its original. Thus the
isolated wide/three-decimal renderer pass is not proof that the whole App can
publish every financial shape. This compatibility bridge is the next prerequisite
before enabling Costs authoring controls.

## Evidence and next work

The receipt records 69 new tests, a 507-test regression selection, final focused
and startup composition reruns, client TypeScript, targeted lint, source tests
and unchanged backend carryover. Overlapping reruns are not added to the test
count. The 11 captured synthetic financial cohorts exercise full facts and
honest unavailable states. The 10 browser cases use the actual desktop/phone
wrappers at 1440×1000 and 390×844, including wide, three-decimal, unknown-FX,
missing-target-currency and saved-payment fixtures. Browser remote/API traffic is
blocked; there were no attempted remote/API requests or uncaught errors.
Screenshots were inspected, including phone bottom-of-payments reachability.

These are local source/repository/recovery tests and an isolated renderer entry,
not authenticated whole-App, compiled release, real services or two real browser
tabs. Backend protocol/type tests from the predecessor remain prior evidence;
the backend was unchanged and those tests were not rerun here. Source and
browser evidence are retained in the local qualification stage.

Next, implement the precision-safe compatibility path for linked expense,
booking and export consumers, restore the full Costs interaction/authoring/review
flows against retained first dispatch, then qualify the exact compiled App,
real services, desktop/phone cold recovery, competing tabs, interrupted
publication and export history/capacity before the paired rollout. The existing
managed export cap stays 8 MiB. No unbounded/paged history acceptance is inferred
from these small fixtures. SQL284, 32 pending financial migrations, IndexedDB18,
archive19 and queue2 are unchanged.
