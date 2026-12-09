# Payment controls — B04e local checkpoint

The Family Costs view now connects Add payment, Edit payment, Undo payment,
Record transfer and Settle all to the existing exact payment and settlement
contracts. This checkpoint qualifies a local web candidate. It does not enable
normal release or native financial writes, finish B04e, or upgrade TREK.

## Admission and ownership

The separate `VITE_FAMILY_COSTS_PAYMENT_CONTROLS_QUALIFICATION=local-exact-v1`
gate requires the existing complete settlement read and payment recovery/retry
qualifications at the isolated local source, plus a web surface. The cohort must
also explicitly request `paymentControls` together with complete planner reads,
expense commands and payments. Ordinary bootstrap does not request it. Read,
expense editor and payment controls keep independent admission.

The owned workspace captures the published exact financial head, Trip,
user/Person/Family, source-owned database, current planner controller and sign-in
fence. A new read or form cannot silently adopt another financial generation.
Review checks fresh server context against the opening scope, Trip revision,
expense/payment collection revisions, prior payment existence/revision and
explicit replacement target. Settlement review also checks the canonical full
money summary. PostgreSQL observation/state hashes remain opaque server facts;
the UI does not attempt to recreate PostgreSQL hashing. Existing versioned
context/command functions retain authority and concurrency enforcement.

Private-session end, source/account changes, controller replacement and Trip
retirement close the form's workspace. The payment entry keeps its original port
across its own publication pause so the mounted form does not lose its retained
request. Payment and expense editors cannot be opened simultaneously.

## Exact amounts and explicit review

The shared dialog accepts exact decimal strings, current roster endpoints,
saved date and note. Blank date stays undated. Historical payment editing keeps
the saved source precision and original conversion/target by default; editing
historical metadata does not silently reprice the payment. Unknown historical
precision permits the unchanged amount, or an explicit new known conversion.
New conversions use the catalog precision, current Trip target and explicit
identity/manual rate. Manual effective time is interpreted in UTC. There is no
floating point money conversion or live FX lookup.

Review payment/Review undo makes a fresh read without a business write. The
review shows the exact amount or actual prepared settlement transfers, and the
explicit conversion or preservation choice. A second Record payment/Confirm
undo action submits. Each mounted draft has one operation UUID, frozen input,
original request and first-dispatch promise. Fields lock once review starts.
Changed drafts, retired owners and repeated clicks cannot rebuild a different
request or start another dispatch. A failed review requires close/reopen.

## Retention, recovery and publication

Fresh admission owns the existing exclusive queue lock while checking unresolved
Trip work and retaining the original. Offline state, dirty rows, imports,
uploads or another original request refuse new admission. The retention callback
performs local checks only; authentication happens before it. No new queue
format, database version or archive grammar is introduced.

First dispatch reuses PaymentRecoverySession: inspect the original outcome,
send that exact request only when unknown, read the full checked settlement
snapshot, publish the complete planner/financial view and only then retire the
original into the durable journal. A lost reply or failed refresh is held for
original recovery. Reopening recovery inspects the original result rather than
constructing a replacement payment. A cancellation observed before dispatch
refreshes and retires the original without sending the payment, and is displayed
as cancelled rather than saved or still pending.

Settlement completion now checks the prior published financial cohort as well
as the returned complete snapshot. An incomplete response cannot drop expenses
at an unchanged expense collection revision merely because a payment changed.

## Verification and limits

The broad regression selection passes 2,481 tests in 93 files. The focused
selection passes 63 tests in three files and overlaps that run; counts are not
additive. It covers frozen review/confirm, exact wide/three-decimal amounts,
original FX preservation, create/replace/delete, quick/all settlement,
owner/source/session/head retirement, stale collection clocks, unresolved local
imports, cancelled outcomes, lost replies and failed publication/recovery.
Client TypeScript passes. Targeted lint reports zero errors and 34 warnings,
including fixture casts, function complexity/length and inherited warnings.
The five source-preservation suites pass 74 checks. Backend carryover and the
publication policy remain unchanged.

Workspace tests use the real typed SDKs, source-owned IndexedDB, retained
original queue/journal, recovery engine and complete publication controller.
RPC/context/acknowledgment contracts are captured synthetic fixtures; ancillary
full planner reads are modeled. These are not new SQL or hosted-service tests.
Actual Costs Add payment to owned entry is component-tested with a modeled
workspace. The separate browser renderer exercises the real shared form and
private lifetime with synthetic owners and modeled status-only workspace
results: seven scenarios each on desktop and phone (14 cases), plus ten existing
default read-only renderer cases. Exact digits, separate review/confirm, one
modeled attempt, held unknown, final-field/confirm reachability and viewport
width pass. Screenshots are inspected, including the wide-amount phone wrap.
No remote/API request or uncaught browser error is accepted. This renderer does
not establish whole-App, Auth/RLS, actual RPC, journal-write or real-tab acceptance.

## Next delivery work

Finish payment/settlement proposal and governance interactions and expense
deletion controls, then remaining inline-table/preference and broader Costs
parity. Existing-edit and new-control SQL acceptance, exact compiled whole-App
verification with real services, desktop/phone cold recovery, competing real
tabs, interrupted publication and export history/capacity still precede paired
rollout. The older numeric offline precision boundary and 8 MiB managed
archive/export cap are unchanged. Small fixtures do not qualify unbounded or
paged retained history. Full localization remains part of broader interaction
parity.

SQL284, 32 pending financial migrations, IndexedDB18, archive19 and queue2 remain
unchanged. Nothing was published, migrated or deployed, and hosted production
state was not newly inspected. TREK v5.2.2 remains deferred. No user action is
needed for the next local work.
