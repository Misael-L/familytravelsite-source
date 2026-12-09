# B04d3 — observed individual payment commands and history

This checkpoint qualifies individual create, correction and deletion commands on
local services. Quick settlement, settle-all, proposal/review governance, durable
browser queue integration and full Costs product/paired-release acceptance remain
in B04d3/B04e. Ordinary and native controls are not enabled. TREK v5.2.2 remains
deferred.

## One payment row, one immutable operation outcome

Migration `20261207125517_family_retained_individual_payments.sql` preserves the
canonical payment row from schema279. A private operation journal retains the
exact submitted command, actor and original sign-in identity, SHA-256, terminal
status, before/after receipt and recording time. Its unique actor/operation key
prevents duplicate publication. Historical payment IDs cannot be recreated after
a committed deletion. A normalized junction holds real same-Family Person
references for published participants and recording actors, including deleted
payments. These rows and the journal cannot be updated, deleted or truncated.
There is no second live payment ledger.

The public context/save APIs require current Auth/MFA, linked Family identity,
the existing Costs FX qualification and Direct Costs authority. Proposal-only
actors are refused rather than silently receiving Direct permission. Contexts
bind the exact desired values to the complete coherent expense/payment cohort,
Trip and collection generations, selected people, currencies and provider quote.
The context carries a compact existing-payment revision/digest; it does not
embed an unverified copy of published state in a retained attempt.

A save locks the existing Trip recovery gate, checks the original signed session
and revalidates the exact observation before publication. It records payment,
row/collection/Trip generations, participant references, audit and outcome in
one transaction. Reusing an operation with changed input, stale observations or
terminal cancellation refuses. Identical retries return the original receipt;
no-op saves retain an outcome without changing the money or generations.

Payments preserve source precision and recorded FX. The caller can explicitly
preserve existing FX for amount/metadata corrections or select qualified identity,
manual or immutable provider evidence. New/reassigned participants must be active
Trip travelers; unchanged archived/removed participants retain metadata access
under current manager authority. Unknown legacy money can receive an explicit
calendar day/note without guessing source precision, rate direction or target.
Its original stored amount text and non-finite legacy rate observation remain
unchanged. New precise money is never coerced from JavaScript numbers or rounded
by a numeric column modifier.

## Recovery has separate authority from dispatch

A current eligible successor sign-in may inspect or terminally cancel the same
saved original. It cannot dispatch the previous session's command, rebuild its
observation or substitute another operation. Recovery remains available when the
new-write qualification closes, while current session, Family, Person and Trip
read access still apply. A cancelled unknown attempt is retained as attempted
input, not evidence that a financial mutation occurred.

The SDK validates and freezes exact desired/context/command/acknowledgement and
outcome shapes. The source-bound original survives a JSON round trip. Its client
checks source, account, session, Family, Trip and surface before and after awaits.
It never automatically retries a lost reply. The authenticated transport uses
explicit allowlisted APIs and the existing source/Auth fences. There is no raw
payment-table or legacy settle-all fallback. Durable browser storage/recovery UI
and the ordinary compiled App remain separate acceptance work.

## Format7 preserves operation history

Managed format7 uses `family.financial-export.v6` and
`family.payment-export-policy.v2`. It preserves the current linked requester's
originals/outcomes, every published payment effect (including other authors and
deleted rows), relational participant references and all immutable quotes needed
by current and historical published states. Other authors' cancelled/private
attempts, original commands and sign-in identities are not exported. The policy
remains `preserve_only` with replay disabled. A backend financial export cannot
be reconstructed into a writable source-bound browser original.

The strict reader validates history identities, requester privacy, acknowledgements,
collection generations, Person reference coverage and exact historical quote
closure. Formats1–6 remain readable under their contracts. Existing managed
artifacts stay byte-identical. An older-format request refuses before job creation once retained payment
history exists. A shared Family lock serializes this admission with the first
retained operation, and operations wait for earlier exports to finish. No
unfinishable older job or silent history omission is introduced. The unchanged
compiled Edge worker and private Storage signer deliver format7, and the browser
verifies original size and checksum for formats5–7 without reserializing bytes.

The existing 8 MiB managed-export limit still applies. Full Costs acceptance must
include history/capacity boundaries; this checkpoint does not qualify unbounded
history, paged archives or all-family scalability. Future batch/proposal protocols
must extend and qualify their complete export closure before admitting writes.
IDB/archive18 and queue schema2 are unchanged here.

## Qualification and rollback

Only schema/static metadata is restored into nonce-owned local services. All
actors, sessions, data and Storage objects are synthetic. Business calls use real
GoTrue/TOTP and PostgREST with unchanged compiled export Edge functions and signed
private Storage downloads. No API grants, function-body patches or injected SQL
claims are used to make a business test pass.

All 69 database/service/rollback checks passed. The SDK passed 62 tests against
actual command receipts and managed download bytes; focused regression passed
398 tests in ten files. The 44 client request/download tests, both TypeScript
checks (client heap bounded at 8 GiB), carryover and 74 source checks passed.
Security advisors remain unchanged, including the inherited synthetic pg_cron
placement warning. All owned services were retired and preexisting containers
remain preserved. The committed regression fixture contains synthetic data only.

The unused281 reverse requires exact installed routines/owners/ACLs, private table
authority and absence of retained operations, participant references or format7
jobs. It restores the old builder and removes only this unused installation.
Used history requires forward recovery. Earlier migrations, existing RLS and
role memberships remain preserved; failed forwards/reverses remain atomic.
