# Individual payment proposal governance — schema283

This checkpoint covers individual payment creation, correction and deletion through
proposals and independent Direct Costs review. It extends the locally qualified
Direct payment and quick/all settlement paths. Settlement-batch proposal/review,
durable browser payment recovery, ordinary Costs/native controls and B04e full
product/capacity/paired-rollout acceptance remain. TREK v5.2.2 remains deferred.
No hosted database, Edge deployment, source publication or Cloudflare activation
is performed by this checkpoint.

## Business behavior

A current Costs proposer observes an exact proposed payment against one complete
expense/payment cohort. The business observation has no Auth scope: Trip and
collection generations, compact current payment revision/hash, selected targets,
frozen FX/quote facts and desired payment date/note are hashed separately from the
caller's identity. The original still binds the actual author, Family, Trip,
source and signed-in session. Submitting it creates immutable proposal history
and participant references, without changing payments, balances or Trip/payment
generations. Stale author observations refuse before submission.

A different currently authorized Direct Costs reviewer receives the proposed
business data and current payment state, plus their own scope. The author's
private user/session identity is not invented or disclosed. Approval revalidates
the complete original financial observation under the existing Trip gate; it
never silently refreshes amounts, prices, currencies or generations. It then
executes a real existing individual payment command as the reviewer, with a new
execution identity linked to the decision. The canonical payment, its original
receipt and history, governance receipt, participant links, terminal decision and
audit commit together. A failure after payment creation rolls all of them back.
The same review original retries to one result; competing decisions have one
winner. Self-review is refused.

Rejection can resolve a stale proposal without changing money. Only the current
linked original author may withdraw it. Approved/rejected/withdrawn proposals
cannot receive another decision. A successor sign-in can inspect or cancel the
same source-bound original, but cannot dispatch the old session's command.
Outcome recovery remains available after new-write qualification closes. Saved
author withdrawal also remains available after that gate closes. Revoked sessions
and foreign Family scopes remain refused. Client code never automatically retries
or rebuilds an uncertain original.

Unknown legacy money may receive an explicit date/note proposal while its stored
amount and unqualified FX remain unchanged. New unqualified legacy money remains
forbidden by the existing ledger guard. Provider-selected pending requester
proposals preserve their immutable quote even before any payment is published.

## Relational architecture and authority

The canonical payment table and existing Direct operation journal remain the
published money path. New private tables hold:

- Immutable author/reviewer/withdrawal originals and terminal outcomes.
- One terminal decision per proposal, linked to its real decision operation and,
  for approval, the real published individual payment operation.
- Historical same-Family Person references for actors, participants and recorded
  payment provenance; these survive deletion or later correction of live payments.

Foreign keys, immutable/no-truncate guards and registered binding triggers enforce
relationships independently of the API. A deferred constraint requires every
committed decision operation to have its resolution in the same transaction. Its
private owner-executed trigger is necessary because deferred checks fire after
the API function's execution role unwinds; it has a fixed search path, registered
trigger checks and no callable API grant. All new tables deny application role
access with RLS and revoked table grants. Existing role memberships and RLS remain
unchanged. Family/actor export and pending-queue indexes support the actual queries.
Individual, quick/all and governance operations share one actor/operation namespace.

The public wrappers expose explicit context, save, outcome, list, detail and
format9 request endpoints. They retain current private-session/MFA, live Family
and Trip identity, domain authority and Costs FX qualification checks where needed.
No raw-table, old-settle or older-export fallback is added. SDK validation reuses
existing payment money/receipt codecs with the actual caller's scope; this is data
validation and never supplies another person's Auth identity or grants permission.

## Versioned evidence and recovery boundaries

Format9 / `family.financial-export.v8` adds requester-owned governance originals,
redacted proposal references, all scope-free published decision effects, relational
terminal/execution links and historical People. It includes the complete earlier
payment, batch, expense, receipt and FX graph. Other authors' private originals,
sign-in fields and unpublished notes are excluded. The strict reader checks every
published approval against its actual existing payment effect and rejects missing
parents, decisions, effects, quotes or Person links, wrong actors and replay policy.
The policy is preserve-only; export evidence is not writable browser recovery state.

The shared Family export/history lock refuses new insufficient formats before
creating jobs and requires active older jobs to finish before first governance
history. Existing predecessor artifact bytes remain unchanged. The unchanged
compiled Edge worker and private Storage signer produce format9; the website
helper explicitly requests it and checks size/checksum before delivering original
bytes. Normal AdminPage export admission is not switched here.

Original commands and acknowledgements are bounded at 128 KiB, pending list entries
at 256, descriptors at 256 KiB and source-bound client originals at 512 KiB. The
inherited managed artifact cap remains 8 MiB. Unbounded history, paged archives,
ordinary/native Costs UI and durable browser originals are not qualified here.

## Qualification and rollback

All 70 database/service/rollback/frozen-source checks passed. The SDK passed 75
governance, recovery and export tests against fresh actual service bytes, with no
skipped cases. Focused regression passed 482 tests in twelve files; website request
and original-byte delivery passed 58. Both TypeScript checks, backend carryover
and 74 source checks passed. Local security advisors remain unchanged, including
the inherited synthetic pg_cron placement warning. Exact receipts are recorded
in the checkpoint. All service
actors, data and media are synthetic; business calls use real local GoTrue/TOTP,
PostgREST and the existing compiled Edge/Storage path. Legacy money is seeded
before its original integrity migration. An owned temporary resolution CHECK
injects a failure after payment creation, then is removed before the same original
retries. No business routines, application grants or SQL Auth claims are patched
to force a successful flow. Preexisting services and earlier checkpoints remain
preserved.

The unused reverse validates exact routine/trigger definitions, owner/grant/RLS
state, ledger predecessor and absence of history or format9 use. It restores only
the four named predecessor routine bodies and removes the unused new installation.
After any use, recovery must move forward rather than erase history.
