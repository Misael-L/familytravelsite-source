# Payment startup recovery — B04e local port

This checkpoint connects the payment journal to the shared startup recovery
factory and its existing recovery panel. It qualifies the captured recovery
session, complete-current validation and prepared-publication contract locally.
The ordinary App's concrete financial cohort publisher and Costs authoring/review
controls are still next. No normal/native payment admission, compiled-App
acceptance, hosted changes or production rollout is granted here. B04e remains
in progress; TREK v5.2.2 remains deferred.

## Recovery and command ownership

The startup factory accepts an explicit `payments` capability and a
`prepareFinancialPayment` callback. Its independent local-only recovery flag
allows outcome checks after new-write qualification closes. Read-only entry uses
the existing original-work export route. Closed payment qualification and unknown
or mixed originals never grant a payment client permission to interpret/replay
other protocols. Startup discovers the original without a business RPC. Checking,
cancelling or retrying requires a visible user action.

`PaymentRecoverySession` requires an already retained, exact queue row. It has no
new-command submission entry point. All four SDK dialects remain separate:
individual payments, quick/all batches, individual governance and settlement
governance. Source/account, actual Auth sign-in, Family/Person, Trip, layer,
IdRegistry, private-session epoch, platform and view lifetime are fenced. Recovery
permits a current successor sign-in to inspect/cancel an old original. Retry also
requires the original sign-in, web surface and separately qualified writes. It
sends the same immutable original after an unknown check; it does not recreate
context, reprice, restore an author identity or automatically resubmit.

An exclusive queue lock serializes recovery hosts. Identical actions on one host
coalesce; a conflicting action refuses. Cancellation intent is stored before its
request. A lost cancellation response remains visible after reopen and repeats
cancellation rather than dispatching a payment. A lost save response is inspected
without another save. Late cancellation cannot undo a completed payment or a
saved proposal. Proposal withdrawal remains a separate original operation.

## Complete-current publication

The existing `get_family_settlement_snapshot_v1` SQL endpoint is now available
through the strict argument/source/session RPC transport. No SQL changed.
`checkedPaymentCurrent` parses the complete settlement cohort, binds its actual
current scope and checks Trip, expense and payment generation lower bounds.
Acknowledged payment states must match at the exact payment generation. A later
collection may include legitimate corrections/deletions, but cannot report an
older revision or a different state at the same individual revision. Every child
of a settlement batch must be accounted for; a partial settle-all read refuses.

A narrowly scoped payment read guard exempts only the exact checked retained row
and optional journal. Other queued Trip changes, imports, pending uploads,
unknown journals and changed local rows still block publication. The original
known receipt is checked independently from the current read; receipts are not
rendered as present-day balances.

The complete current cohort is passed to the prepared publisher under that guard.
Publication must be synchronous and succeed before retirement. The session then
rechecks Auth, repository revision, local queue/journal and guarded state before
atomically preserving the result and removing the live row. Read, preparation,
publication, late-owner or retirement failures preserve recovery evidence and
invoke discard where a prepared publisher exists. A known archived receipt may
be rechecked without changing its original proof. Native hosts may inspect;
native redispatch remains refused.

The recovery panel now accepts a result-message callback, so a payment proposal
is described as a payment proposal rather than an expense proposal. Existing
expense and other recovery wording remains on its prior path.

## Qualification boundaries and next work

New tests cover strict originals/receipts, cold reopen, all four protocols,
successor checks/cancellation, closed writes, explicit retry, lost replies,
competing hosts, complete-current clocks/effects, partial batches, staged
publication failures and payment-specific React recovery messages. The tests use
source-owned IndexedDB, repository/session mechanics, SDKs and captured synthetic
service fixtures with modeled reads where noted. They do not substitute for real
Auth/services, two real browser tabs, compiled-App or mobile acceptance.
Exact counts and source hashes are recorded in the checkpoint receipt.

Next, connect a concrete complete financial read/publish path to the normal Costs
workspace and planner boundary. Preserve exact decimals, frozen FX, unknown values,
historical People and current proposal/decision state; do not project the new
cohort into an unchecked legacy float or incomplete balance cache. Then connect
observed authoring/review controls to retained first dispatch, and qualify the
whole compiled App through real services, desktop/phone cold reload, competing
tabs, interrupted publication and export history/capacity boundaries before the
paired rollout. The prepared-publication callback is a contract, not evidence
that the normal App's balance renderer is complete.

Archive format19, physical IndexedDB18, queue schema2, SQL schema284 and the 32
pending financial migrations are unchanged. The backend carryover record updates
only the existing RPC transport entry. No website source was published and no
Cloudflare/Supabase service or setting was changed in this checkpoint.
