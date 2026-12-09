# Payment proposals and decisions — B04e local checkpoint

The exact Costs candidate now supports proposing new payments, payment changes,
payment removal, individual transfers and full settlements. Its Payment
proposals panel lists both proposal types and supports reviewer approval or
rejection and author withdrawal. Every action has a read-only review before
confirmation. This continues the existing baseline; B04e, the paired rollout and
the deferred TREK v5.2.2 upgrade remain incomplete.

## Separate admission and identities

`VITE_FAMILY_COSTS_PAYMENT_GOVERNANCE_QUALIFICATION=local-exact-v1` requires the
existing isolated local source, complete settlement read, payment recovery/retry
and web qualifications. The cohort must also explicitly request
`paymentGovernance` with complete planner, expense-command and payment reads.
Direct authoring retains the separate `paymentControls` option/flag. Neither
read nor direct-write admission alone enables governance. Normal startup and
native controls are unchanged.

The shared payment workspace captures the exact published head, Trip,
source-owned database, controller and current user/Person/Family/sign-in scope.
The proposal SDK uses the actual author's scope; the reviewer and withdrawal
SDKs use the actual caller's scope. Scope-free business facts remain separate
from Auth identity. No author's session is manufactured for a reviewer and no
proposal is converted into Direct authority. Proposal preparation checks fresh
scope and all three financial clocks; payments additionally check saved payment
existence/revision and replacement target, while settlement checks its full
canonical money summary and blockers. PostgreSQL hashes remain server facts.

The composer offers an explicit proposal action when admitted, or defaults to
proposing when direct authoring is closed. Creation, replacement, Undo and
quick/all settlement reuse the existing exact fields. Proposal confirmation
uses the corresponding governance original, not the Direct payment command.
Proposing keeps saved payments and balances unchanged until approval. Review
headings and confirmation buttons identify a proposal, and exact amounts,
recorded conversion/target and rates remain visible without a live FX lookup.

## List, detail and decision lifecycle

The panel reads the existing typed payment/settlement proposal APIs. Current
roster labels and retained historical labels are resolved separately from
financial identity. Detail is bound to the listed proposal ID, author and
command hash. Out-of-order reads cannot replace a later selection. A decision
requires the selected object and a fresh matching detail, unchanged published
head, unresolved proposal and observed caller permission. The UI never offers
self-approval/rejection, and withdrawal is limited to the author. Backend
functions retain their independent authorization and concurrency enforcement.

Approval/rejection can carry a bounded note, shown in the final review;
withdrawal has no note field because the backend command carries none. Saved
proposal facts and currently saved payment facts remain separately labelled.
The same dialog serves desktop and phone. Repeated review/confirm clicks share
one operation, frozen decision, original and dispatch promise. Changed choices,
notes, proposal content or caller context cannot rebuild the request. Private
session end synchronously closes the owned workspace; its own publication pause
preserves the mounted request.

Confirmation reuses the exclusive queue check/retention and PaymentRecoverySession.
It inspects the original outcome before dispatch, sends only the retained bytes,
checks the full current settlement and publishes the complete planner before
retirement. Proposed, approved, rejected, withdrawn, cancelled, superseded and
unknown outcomes remain distinct. A lost reply or failed refresh holds the
original for recovery without a second save. An incomplete refresh that drops
original expenses is refused. Local imports and competing unresolved originals
block new admission. No queue, archive or database grammar changes are added.

## Verification and limits

The broad selection passes 2,604 client tests in 98 files. The final focused
selection passes 92 tests in four files; runs overlap and are not additive. It
includes 29 proposal-session checks, 28 actual workspace/recovery cases, 15
proposal-entry component checks and 20 shared payment-form checks (six new
proposal variants). Scope/head/flag/private retirement, three stale clocks,
permissions, self-review refusal, decision/selection tampering, note bounds,
read races and repeated clicks are covered. Client TypeScript, targeted lint
with zero errors, 74 source-preservation checks and unchanged carryover pass.

Workspace checks use real typed SDKs, the source-owned IndexedDB queue/journal,
original recovery engine and complete publication controller. Captured synthetic
RPC/context/acknowledgment contracts are scoped to their modeled fixture Trips;
ancillary complete planner reads are modeled. They cover payment and settlement
propose/approve/reject/withdraw, payment replacement/removal proposals, full
settlement, lost reply and failed publication recovery, original expense
preservation, imports and known cancellation/supersession without dispatch.
These are not fresh SQL, RLS, Auth or hosted-service acceptance tests.

Twenty new renderer cases cover desktop and phone. Sixteen use the actual Costs
proposal entry with a modeled review workspace. Four use the real shared
composer with a modeled author workspace and supplied currency catalog; they do
not qualify the composer's live catalog path. Review/confirm separation,
self-review controls, author withdrawal, exact wide amounts, full-settlement
preview, current-rate display, held unknown and private end after review pass.
The fourteen existing Direct payment renderer cases and ten default read-only
renderer cases also pass. Confirmation remains reachable without page-width
overflow; screenshots are inspected. Source owners and status results are
synthetic/modeled, remote/API requests and uncaught errors are refused, and no
renderer qualifies durable financial writes, real services or the compiled
whole App.

## Next delivery work

Finish remaining inline-table/preference, localization and broader Costs parity.
Existing-edit/new-control SQL acceptance and the exact compiled whole App with
real services, desktop/phone cold recovery, competing real tabs, interrupted
publication and export history/capacity still precede the paired rollout. The
older numeric offline precision boundary and 8 MiB managed archive/export cap
remain. The bounded proposal lists and small fixtures do not establish unbounded
history or paged-archive acceptance.

SQL284, 32 pending financial migrations, IndexedDB18, archive19 and queue2 remain
unchanged. No source was published, migration applied, hosted setting changed or
deployment performed. Production state was not newly inspected. No user action
is needed for the next local work.
