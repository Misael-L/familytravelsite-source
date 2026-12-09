# B04a — exact money foundation

B03 Trip Files is complete. B04 now covers the existing expense, currency,
receipt and payment workflows; TREK v5.2.2 remains deferred. This first unit adds
a closed database foundation. It does not enable Costs writes or convert any
existing expense, payer, share, settlement or receipt.

## Verified baseline

The read-only schema252 inspection found one USD expense, four shares, one payer
and no settlements. Expense and settlement currency values were present; the
inspected amount/rate columns contained no non-finite values or non-positive
rates. This is a narrow inventory, not full acceptance of those legacy rows.

The currency catalog has 30 codes and no precision metadata. Expense, share,
payer and settlement amounts use `numeric(12,2)`. The selected SDK path is
`client/src/integrations/family/legacy/data/supabase/tripExpenses.ts`: it supports
multiple payer contributions but saves the header, shares and payers in separate
requests. The similarly named `family-backend` implementation still differs.
Consolidation must follow actual imports, rather than treating those copies as
interchangeable.

Legacy settlement arithmetic assumes 100 units per currency and has incomplete
negative-allocation behavior. The old settlement RPC silently supplies a missing
currency/rate, rounds to two places, lacks an original-operation receipt and
selects its actor without a Family scope. Payments also lack the date/note fields
that the UI presents. These are implementation targets, not newly admitted
production paths.

The previously recorded settlement-session cache fix is already in the live
website source `7d16dcb31ec858705f9cd1d9452bd47c11afc9df`. Its current repository
file is byte-identical; the four regression tests passed again. Older candidate
fields in the delivery plan are historical evidence.

## Architectural decision

Extend the canonical `public.currencies` table with a nullable `minor_unit`
exponent, bounded to 0..4. An unknown value stays NULL and must be rejected by a
future monetary command; it must never imply two decimals. Seed only currencies
already in the catalog. Do not create a second financial catalog or add unrelated
currencies to the product selector.

The seed is derived from [SIX's ISO 4217 List One](https://www.six-group.com/en/products-services/financial-information/market-reference-data/data-standards.html),
published September 17, 2026 and retrieved December 5. The original XML URL,
digest and 165 code/exponent pairs are pinned in
`scripts/backend/expense-money-iso4217.json`. JPY/CLP/KRW use zero decimal places;
USD uses two. The reference also supports three- and four-place currencies.
This exponent does not specify cash rounding, such as rounding a cash payment to
the nearest five cents.

Use integer minor units for exact source amounts, signed refunds and allocations
in the retained command model. Decimal or integer protocol values must be
strings so JavaScript cannot silently lose integers beyond its safe range.
[PostgreSQL's exact numeric types](https://www.postgresql.org/docs/17/datatype-numeric.html)
provide bounded conversion without floating-point arithmetic. The primitives
accept the exponent explicitly so a future persisted amount can bind its own
historical precision. Catalog changes must not reinterpret old money.

Precision changes and deletion of qualified codes require the migration owner.
The existing catalog RLS/grants remain; a trigger prevents application or service
roles from using those grants to change the new authoritative metadata. Ordinary
catalog fields remain editable under their existing policies. A new code can
remain unqualified until a reviewed reference update.

## Closed implementation

`20261205233847_family_expense_money_foundation.sql` adds the metadata, guard and
three private, invoker-only primitives:

- `parse_money_minor_v1(text, smallint)` converts bounded plain decimal text
  exactly, accepts redundant zero fractional digits and rejects excess nonzero
  precision, invalid syntax, missing units and bigint overflow. It never rounds.
- `format_money_minor_v1(bigint, smallint)` emits canonical decimal text, including
  the minimum bigint and negative sub-unit amounts.
- `allocate_money_minor_v1(bigint, uuid[], uuid)` conserves a signed total across
  1..128 unique participants. It sorts UUIDs, rotates leftover units by a stable
  allocation identity and produces the same result regardless of input order.
  Refund allocations are the exact inverse of positive allocations.

The helpers do not authorize participants. Their future governed callers must
check Family/trip membership, permissions, original operation/session, participant
scope, recorded precision, amount limits and complete aggregate invariants.
PUBLIC, anon, authenticated and service_role have no helper execution grant.
There are no new public RPCs, application gates, cron jobs or external workers.

The unused rollback requires schema253 to be latest and helper grants to remain
closed. It uses RESTRICT. A dependent object or later admission refuses rollback
atomically. It is not a rollback for an integrated expense release.

## Qualification and limits

The new rehearsal owns a fresh PostgreSQL17 instance in bounded RAM, with no
network, public ports, image pull or running background jobs. It restores the
verified schema251 backup, checks the full original projections, and replays the
exact original schema252 SQL/receipt against its sealed catalog. The consumed
252 installer, validator and scheduler are not reopened or modified.

The cold backup predates normal cleanup activation. Its local252 rules stay
disabled; this rehearsal does not claim to reproduce the currently active normal
cleanup scheduler or to qualify a managed-platform restore. No live service,
retained local database, backup generation or production money row is modified.

Qualification results are recorded in
`docs/family-integration/evidence/trek-521/b04a-expense-money-foundation.json`.
The focused client baseline suites cover expense draft translation, recorded FX
and original-session settlement caching; 18 tests passed. They do not qualify
the future Costs implementation.

## Remaining ordered work

1. **B04b:** consolidate the actual multi-payer path; evolve the canonical expense,
   payer, share and item/assignment relations with historically bound exact money.
   Implement atomic observed commands and original-operation reconciliation.
2. **B04c:** same-trip receipt/reservation associations, retention guards,
   recorded FX direction/provenance and uncertain-upload recovery.
3. **B04d:** payment dates/notes, quick-settle and settle-all. Resolve planned,
   partially paid and refund semantics before replacing legacy balance logic.
4. **B04e:** coherent reads, native/repository/UI integration, cold reload and
   full desktop/phone real-service qualification, followed by a paired rollout.

Database253 remains local until the complete command/read/recovery contract has
been qualified. Current production stays at schema252 and the already accepted
Cloudflare website. No user action is required for the next local unit.
