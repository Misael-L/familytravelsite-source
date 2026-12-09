# Direct observed settlement batches — schema282

B04d3 now has a local candidate for quick settlement of one suggested pair and
settle-all of the complete observed debt vector. This checkpoint does not finish
B04d3: proposal/review governance remains, followed by B04e durable browser
recovery, ordinary Costs controls, product/capacity acceptance and paired rollout.
TREK v5.2.2 remains deferred. No hosted settings, database, Edge deployment,
source publication or Cloudflare activation are changed by this checkpoint.

## Recorded business facts and commands

The existing canonical repayment parent remains the money ledger. Three private,
normalized tables record immutable batch originals/terminal outcomes, ordered
payment identities and same-Family historical Person references. The item link
intentionally survives later individual correction or deletion of the payment;
its UUID cannot be reused as a new payment. Referenced People cannot disappear
beneath preserved history. Existing RLS, raw payment write fences and the closed
legacy settle-all RPC remain in place.

The new context computes the full expense/payment cohort in PostgreSQL under the
existing Trip gate. It uses the same exact integer/rational arithmetic as the
client, rounds each recorded expense header once and distributes signed component
remainders deterministically. Frozen source/target units and FX facts are never
replaced by current prices. Planned costs remain outside payable debt; refunds
and one minor unit remain significant. Unknown or mismatched frozen money closes
execution instead of guessing a currency or rate. Removed/archived participants
remain in the complete debt vector; a selected ineligible participant blocks the
batch. Quick settlement may select one eligible suggested pair while other debt
remains, whereas settle-all must admit every selected participant.

The client selects quick/all and the suggested pair, plus explicit actual payment
date/note. It never authors the amount. The saved original binds the complete
cohort, Trip and expense/payment generations, eligibility hash, scope and sign-in.
The server recomputes those facts before any effect and atomically creates every
payment, updates generations and Trip once, records history/audit and returns the
complete before/after summary. Generated repayments use the qualified target
currency with identity FX. Already-balanced settle-all produces a zero-effect
terminal receipt and does not bump money generations. Same-original retries and
concurrency converge on that one immutable result; competing/stale observations
must reconcile. Individual and batch commands share one operation namespace.

Recovery uses the same immutable source-bound original. A matching successor
sign-in may inspect/cancel, never redispatch it. Current qualified recovery does
not require the new-write gate to remain open. The client does not automatically
retry or rebuild a lost original. These are SDK contracts, not a claim of durable
browser/native UI acceptance.

## APIs and preserved export

Authenticated wrappers, with current private-session and domain checks:

- `get_family_settlement_batch_context_v1(uuid,text,jsonb,jsonb)`
- `save_family_settlement_batch_v1(jsonb)`
- `get_family_settlement_batch_outcome_v1(jsonb,boolean)`
- `request_family_settlement_export_v1(uuid)`

Format8 / financial-v7 adds requester-owned private batch originals, all published
scope-free batch effects, ordered child links and complete historical Person
references. It preserves the preceding payment/expense/receipt/FX graph. The
versioned policy is preserve-only and never admits replay. Other authors' private
scope, sign-in and unpublished attempts are excluded; before/after vectors are
retained without those private fields. Individual corrections and deleted generated
payments retain the origin effect and links. Existing compiled export worker and
signer are schema-agnostic and unchanged. The website helper requests format8
explicitly and verifies checksum/size before delivering the original managed bytes;
it never falls back to an older format.

A shared Family export/history lock serializes first batch history against older
export admission. Active earlier-format jobs must complete first; new insufficient
formats refuse before a retrying job can be created. Existing predecessor artifacts
remain byte-identical and readable. Unused reverse validates exact authority and
registered objects before restoring schema281; any use or later migration refuses
history-erasing reversal. Production recovery/rollout still requires its own fresh
capture and paired acceptance.

## Bounds and qualification

The protocol bounds a balance vector to 256 People, a batch to 128 transfers,
originals to 256 KiB and receipts to 512 KiB. The inherited managed artifact cap
remains 8 MiB. The local fixtures do not qualify unbounded history, a paged archive
or general Costs UI/native execution; those remain explicit B04e obligations.

All 70 local service/rollback/frozen-source checks passed. The SDK passed 94
math, receipt, recovery and history tests against actual fresh service bytes, with
no skipped cases. Focused regression passed 388 tests in ten files; the website
request/original-byte suite passed 54. Both TypeScript checks, carryover and 74
source tests passed. Local security advisors remain unchanged, including the
inherited synthetic pg_cron placement warning. Exact evidence is in the checkpoint. Fixtures use synthetic accounts, real local GoTrue/TOTP/REST and the
existing compiled Edge/Storage export path. The deterministic second-child failure
injection uses an owned temporary CHECK and sequence, then removes both before
positive retry; business routines and application grants are not patched to force
acceptance. Preexisting containers and all earlier checkpoint data remain preserved.
