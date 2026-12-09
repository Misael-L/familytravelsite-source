# Settlement proposal and review governance — schema284

This checkpoint completes B04d3 and B04d locally for the server/SDK payment and
settlement protocols. Direct individual and quick/all commands, individual payment
proposals, and now quick/all settlement proposals have retained originals,
terminal outcomes and versioned preservation. B04e follows: durable browser
payment recovery, ordinary Costs/native controls, complete product/capacity checks
and paired production rollout. Those product and production acceptance boundaries
remain unqualified here. TREK v5.2.2 remains deferred. No hosted database, Edge
service, source publication or Cloudflare activation changes in this checkpoint.

## Business flow

A current Costs proposer selects one suggested quick-settlement pair or the whole
settle-all vector, together with explicit actual payment date/note. Amounts come
from the complete server-observed expense/payment cohort, frozen FX facts and
exact signed rounding. Planned costs stay outside payable debt; one minor unit
remains payable. The proposed business carries no author's Auth scope. The saved
original separately binds the real source, author, session, Family and Trip.
Submitting it writes immutable proposal history and historical Person references
without creating payments or changing Trip/payment generations.

A different current Direct Costs reviewer receives the proposed business and
current money summary, under their own scope. Approval revalidates the exact
original financial observation, participant eligibility and desired metadata. It
never silently reprices or refreshes a stale proposed settlement. It invokes the
existing Direct atomic settlement command as the actual reviewer and links the
terminal decision to that real batch receipt. Every generated payment, ordered
batch item, historical Person reference, generation, audit, immutable outcome and
decision commits together. Failure after both children are created rolls all of
them back; retrying that same original publishes once. Already-balanced settle-all
gets a real zero-effect batch receipt without money or Trip generation changes.

Competing decisions have one winner. Identical author/review retries converge on
the original receipt. Rejection resolves stale facts without changing money; only
the linked original author may withdraw. Self-review and later decisions on a
resolved proposal refuse. A successor sign-in may inspect/cancel the same retained
original but cannot dispatch the old session's request. Outcome inspection and a
saved author withdrawal still work when new-write qualification closes. Revoked
sessions and foreign Family scope remain refused. The client never automatically
rebuilds or retries an uncertain original.

Removed participants remain in the complete debt vector and block selected
settlement; unknown or changed frozen target money blocks approval without guessed
FX or discarded debt. Quick settlement preserves uninvolved balances and planned
costs. Approved child payments can later be corrected/deleted through the existing
individual protocol while their batch and decision history remains intact.

## Relational model and enforcement

The canonical payment and existing batch/item tables remain the money path. Three
new private history tables hold settlement governance originals/outcomes, one
terminal decision per proposal linked to its actual batch execution, and historical
same-Family People. They do not introduce a second live ledger or polymorphic
foreign keys. Actor/operation keys share the namespace with individual payments,
Direct batches and individual payment governance.

Foreign keys, registered binding triggers and a deferred completeness constraint
bind proposals, decisions and real canonical batch receipts independently of the
API implementation. The private owner-executed deferred trigger handles transaction
end after the API role unwinds; it has a fixed search path, registered-trigger
checks and closed execution grants. All history is immutable and non-truncatable;
RLS and revoked application grants keep new tables private. Existing roles/RLS
remain unchanged. Family/actor and pending-queue indexes match the actual reads.

Public endpoints explicitly cover context, save, outcome, list, detail and the new
export request. They retain current private-session/MFA, linked Trip/Family identity,
Costs authority and existing FX qualification checks. SDK shape/math validation uses
the actual caller's scope and never creates an author's Auth identity or permission.
These are source-bound SDK contracts; ordinary and native UI admission remains B04e.

## Format10 preservation

Format10 / `family.financial-export.v9` adds requester-owned settlement originals,
redacted proposal references, scope-free published decision effects, terminal links
to real batch execution and complete historical People. It retains all previous
payment, batch, individual-governance, expense, receipt and FX evidence. Other
authors' private originals, sign-in data and unpublished notes are excluded.

The strict reader checks decision/parent/mode/actor relationships and exact batch
receipt identity. It rejects missing or partial payments, decisions, batch effects,
Person references, wrong actors and replay admission. Person coverage includes
uninvolved quick-settlement balances. The policy remains preserve-only; this export
is not writable browser recovery state. Existing compiled Edge worker and private
Storage signer are unchanged. The website helper explicitly requests format10 and
verifies byte count/checksum before delivering the original managed bytes.
Normal AdminPage export requests are not switched in this checkpoint.

The shared Family export/history lock requires active older jobs to finish before
first new history and refuses new insufficient formats before job creation.
Predecessor artifacts remain byte-identical and readable. Commands are bounded at
256 KiB, governance acknowledgements at 1 MiB, descriptors at 512 KiB, client
originals at 2 MiB and pending queues at 256 entries. Existing exact settlement
bounds remain 256 balance People and 128 transfers, with a 512 KiB batch receipt.
The managed artifact cap remains 8 MiB. Unbounded history and paged archives are
not qualified; full history/capacity acceptance remains B04e.

## Qualification and rollback

All 80 service/rollback/frozen-source checks passed. The SDK passed 91 governance,
math, recovery and export tests against fresh actual service bytes, with no skipped
cases. Focused regression passed 557 tests in fourteen files; website requests and
original-byte delivery passed 62. Both TypeScript checks, backend carryover and 74
source checks passed. Local security advisors remain unchanged, including the
inherited synthetic pg_cron placement warning. Exact receipts are in the checkpoint. All accounts, data and
media are synthetic; business calls use real local GoTrue/TOTP, PostgREST and the
existing compiled Edge/Storage path. An owned temporary terminal-resolution CHECK
injects failure after both payment children are created, then is removed before
positive retry. No business routines, application grants or SQL Auth claims are
patched to force success. Owned services are retired; preexisting services and
earlier checkpoints remain preserved.

Unused reverse checks exact installed routine/trigger definitions, owners, grants,
RLS, predecessor ledger and absence of history or format10 use. It restores only
five named predecessor routine bodies and removes the unused new installation.
Any use requires forward recovery rather than erasing retained history.
