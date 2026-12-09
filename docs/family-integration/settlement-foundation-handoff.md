# B04d1 — preserved payment history and exact expense settlement basis

This checkpoint completes the first local B04d foundation. It does not complete
payments, the settlement reader, UI acceptance or production rollout. B04c's
assembled App acceptance remains evidence for its schema277 artifact; no new
compiled payment artifact is claimed here. TREK v5.2.2 remains deferred.

## Existing behavior and reference preservation

The actual schema277 rehearsal reproduced four destructive reference effects:
deleting the sender or recipient deletes the recorded payment; deleting its
recording Person or currency nulls that historical reference. The legacy math
also divides by the recorded exchange rate, assumes two decimal places, omits
negative payer contributions and ignores one-cent debts.

Migration `20261207113346_family_settlement_history_references.sql` changes the
four named Person/currency foreign keys on the existing canonical
`trip_expense_settlements` table to validated `NO ACTION DEFERRABLE INITIALLY
IMMEDIATE`. It adds one leading index for each reference. It neither rewrites
payment rows nor creates a replacement ledger, installation table or API.
Table permissions, RLS, function definitions/owners/ACLs, feature flags and the
Trip-deletion contract stay unchanged. Existing historical nulls remain null.

Archiving a Person or removing a traveler from the Trip preserves payment
history. Deleting a referenced Person/currency is refused. A separately reviewed
reference-reconciliation transaction can explicitly defer a constraint, reassign
the reference and then validate it. Deferral alone cannot erase a payment or
leave a dangling reference at commit. This migration does not authorize such a
reconciliation or settle its broader audit/business requirements.

The forward migration checks exact schema277 and the four predecessor FK
shapes, and refuses existing new-index names. The reverse requires exact278,
validates the four installed constraints and index definitions, and restores the
prior constraints/indexes plus migration ledger without changing money rows.
Both failure paths roll back atomically. Since the reverse restores the former
cascades/nulling behavior, disable any dependent payment release before using it.
This reference-only reverse is data-preserving; it is not a reversal of future
payment-format or financial-command migrations.

## Exact arithmetic and semantics

`family-backend/src/lib/costs/exactSettlement.ts` is a pure, unconnected building
block. It parses the entire existing expense snapshot v3 and uses its actual
canonical effective shares, payer contributions and frozen FX facts. It does
not reconstruct equal shares or reinterpret allocation version1 as version2.
No live rates, binary money arithmetic, current-currency fallback or legacy
inverse conversion is used.

For each expense, convert the header once in the recorded direction: target
units per source unit, with signed half-away-from-zero rounding. Convert payer
and share components using exact integer numerators, truncation toward zero,
then distribute the remaining target minor units by signed fractional remainder
and canonical Person UUID tie-break. Each side sums to the same converted
header. Negating a refund negates the entire allocation, including tied
remainders; input order cannot move a rounding cent. Intermediate arithmetic is
wide integer; published amounts/balances must still fit PostgreSQL bigint.

The semantics retained from the normalized expense aggregate are:

- No payers means planning: include its projected amount in planned costs, but
  create no payable internal balance. This includes unallocated planning costs.
- Existing payers must cover the complete signed expense amount. Partial expense
  funding is currently rejected by the server/parser. Supporting it would need
  a new observed aggregate contract and an explicit external-outstanding policy;
  an unbalanced or proportional interpretation is not silently introduced here.
- A recorded settlement payment may later repay part of an existing internal
  debt. This is separate from partly funding an expense; retained payment
  commands and the coherent payment reader remain B04d2/B04d3.
- Negative expense/refund payer and share contributions retain their sign. Paid
  expenses with no participants are explicitly unavailable for netting.
- Missing historical FX or a different frozen target/precision makes the entire
  expense basis unavailable. It does not publish a reassuring partial balance.
- The deterministic matching primitive accepts only zero-sum exact balances and
  retains a single minor unit. It claims neither a minimum-transfer optimum nor
  payment authority. Archived participants cannot disappear from arithmetic just
  because they are absent from a current traveler roster.

An expense basis explicitly says `includes_payments: false`. It is not the full
settlement result and is not wired into the existing Costs screen. Publishing
it as current debts before netting a coherent, complete payment cohort would be
incorrect. The current UI refusal remains until the replacement is qualified.

EUR12.34 and EUR0.30 at 1.25 USD/EUR produce USD15.43 and USD0.38: USD15.81,
consistent with the individually rounded expense totals. They do not yield the
old inverse-rate USD10.11 or the differently rounded combined-source USD15.80.

## Validation and remaining work

The exact277/278 local service rehearsal passed 32 database/reference/rollback
checks, preserving every original payment field and all routine/RLS authority.
It reproduced the four old destructive paths and tested archiving, roster
removal, deferred rejection, explicit reconciliation, drift/later-migration
refusal, failed forward/reverse, post-use reverse and reapply. Security advisors
remain unchanged, including the inherited synthetic pg_cron placement finding.
Only nonce-owned local services and fresh synthetic records were used; owned
services were retired and all preexisting containers were preserved.

Forty engine tests include 3200 generated signed allocation cases. A separate
PostgreSQL numeric conversion oracle supplies 336 signed/precision/rate results
and agrees with the TypeScript engine. The genuine retained SQL v3 expense
snapshot also parses and computes correctly. The focused regression suite passed 186 tests in six files; backend TypeScript,
carryover and 74 source checks passed. Their logs are preserved in the checkpoint.
No payment browser/service command acceptance or rebuilt App is inferred.

Next is B04d2: exact source payment money and frozen precision, explicit usable
or unknown FX provenance, actual payment date/note, and one coherent expense +
payment cohort. Preserve legacy unknown dates, precision and targets rather
than inventing them from created_at or today's catalog. Use the existing
canonical payment identity. Payment corrections and FX changes must preserve
review/audit/original-operation evidence. B04d3 then adds retained individual,
quick and settle-all commands with atomic balanced results and cold lost-reply
recovery. B04e retains full ordinary Costs/product/paired release acceptance.

Local target is schema278 with 26 pending financial migrations. Archive/IDB18,
queue schema2, hosted Supabase, Cloudflare and source publication are unchanged.
No user action is required for the next local work.

The implementation follows PostgreSQL's [foreign-key and deferral rules](https://www.postgresql.org/docs/17/ddl-constraints.html)
and the existing Supabase [database function privilege model](https://supabase.com/docs/guides/database/functions).
