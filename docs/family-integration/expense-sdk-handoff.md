# B04b3a — one expense SDK and exact command wire contract

B04b3 is in progress. This first unit consolidates the actual duplicate SDK and
adds the shared exact-money contract/client. No new migration, public API,
application admission, hosted change or source publication is included.
Production remains at schema252; the local qualified SQL predecessor is255.

## Implemented

`family-backend/src/data/supabase/tripExpenses.ts` is now the one implementation
for preserved Family and website callers. The website's old implementation is a
re-export. It retains the website's multiple-payer contributions and the existing
single-payer fallback. Function-identity and adapter tests verify the actual
website/backend path. This preserves legacy behavior while eliminating a
previous difference between those two callers.

The old numeric reader/writer interface remains explicitly legacy. Consolidating
it does not qualify its separate header/share/payer requests or turn them into
atomic commands. Existing Costs controls remain closed. B04b3b/c must replace
those actual callers before any schema253–255/application rollout.

`exactMoney.ts` parses plain decimal strings with bigint arithmetic and supports
qualified exponents0–4, signed refunds and the full PostgreSQL bigint range.
Extra nonzero fractional digits, float/scientific/coerced inputs and overflow
are refused. Trailing decimal zeroes are accepted without rounding. Formatting
preserves historical precision and bigint minimum. Rate validation preserves
an explicit exact string; it does not establish FX provenance or perform FX
conversion.

`expenseContract.ts` validates complete desired aggregates, command contexts,
normalized saved states, receipts and outcomes against the qualified SQL255
contract. Money and independent expense revisions remain strings, including
values beyond JavaScript's exact integer range. It retains historical allocation
versions and server-computed effective shares rather than silently recalculating
legacy ownership. It checks balanced participants/payers and assigned normalized
ticket items. It does not replace authoritative SQL authorization/allocation or
claim to recompute the server's JSONB SHA256.

`expenseCommandClient.ts` has no default Supabase/table/HTTP transport. A later
qualified authenticated port must supply context/save/outcome calls. Captured
originals are deeply frozen and never rebuilt from a later context. Save checks
original scope, targets, observations, authority and the server's dispatch gate;
native callers also require native admission. SQL255 currently reports both
gates false, so this client refuses a save before transport dispatch.

Owner fences cover success and failure after an asynchronous request. An old
Family's failed-request error cannot cross an account/server/session boundary.
Current successor sessions can check/cancel their original operation, but cannot
resubmit its predecessor-session command. Receipts must match the original's
identities, revisions, action and Direct/Propose publication. Unknown outcomes
remain unknown; the client neither retries automatically nor owns/removes cached
or queued work. Review command transport and durable native/archive integration
remain later work.

## Qualification

A fresh owned offline RAM-backed PostgreSQL17 fixture replays the sealed252–255
migrations against the verified backup. It runs all87 prior modeled command
checks and captures only fresh synthetic records inside their rolled-back
transaction. The reference includes a deleted original's retained receipt,
terminal unknown-operation cancellation and a normalized negative ticket split.
No backed-up business record or real Auth token is exported.

The final72 SDK/wire checks consume that real SQL output. The checked-in reference
is the same synthetic capture, bound by SHA256. All321 original projections /
306109 rows and the catalog remain preserved; the owned fixture is removed.
No real GoTrue, HTTP, managed-platform restore or complete UI expense acceptance
is claimed. Earlier captures are historical rather than final admission.

The full697 backend tests and337 affected website tests pass. Publication policy
checks pass49 cases. The carryover guard's75 corruption/provenance tests pass;
its final exact-byte command is also checked. Both configured TypeScript checks
and targeted client lint pass. The final checked-in synthetic reference also
passes its five default-loader checks.

The carryover audit initially found stale metadata for14 earlier committed
import/Auth/upload source files. Their exact current bytes match their recorded
Git ancestors; no prior runtime file was edited. Approved revision/addition
records now identify those commits and retain superseded bindings in
`historicalRevisions`. No original baseline hash or source guard was weakened.

The separate historical `check-backend-import.py` still refuses the inherited
`supabase/config.toml`: its immutable-origin hash predates existing forward
configuration changes. Current config bytes equal the preceding commit. This
unit changes neither that config nor the guard. The exact diagnostic is retained
in the evidence; reconcile forward configuration provenance before the paired
release instead of bypassing the origin check. It does not prevent local reader
or caller preparation.

## Remaining B04b3 work

- **B04b3b — coherent reads and projections.** Replace the multipart numeric
  `listTripExpenses` reader and update `repository.expenseList`,
  `completeTripCompanions`, `completeTripProjection` and `views.expense`. Bind one
  authorized generation, exact string money, normalized ticket items and
  allocation versions through online/offline projections and caches.
- **B04b3c — actual command/recovery and cross-caller integration.** Replace
  `tripResourceMutations.saveExpense` and legacy staged-expense behavior with
  observed originals; add reviewer and native/archive recovery. Qualify Trip
  copy, generic booking links and proposal/database callers against the new
  financial model. Keep unsupported paths gated until their tests pass.
- **Before release.** Resolve the inherited origin/configuration provenance
  mismatch. B04c–e still cover receipts/retention, frozen FX provenance,
  payments/settlement, boundary-size performance, real services, desktop/phone
  acceptance and the paired release. B04b3a's test counts do not complete B04b3
  or the full expense product. TREK v5.2.2 remains deferred.
