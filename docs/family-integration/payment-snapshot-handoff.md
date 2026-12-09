# B04d2 — exact payment records and a coherent settlement reader

This checkpoint qualifies the local payment model and read contract. It does not
admit retained payment writes, wire ordinary Costs controls, qualify the native
client or deploy the candidate. B04d3 must first close versioned payment exports,
then implement observed individual/quick/settle-all commands and recovery.
B04e retains complete product and paired-release acceptance. TREK v5.2.2 remains
deferred.

## One canonical payment record

Migration `20261207115316_family_exact_payment_snapshot.sql` extends the existing
`public.trip_expense_settlements` row. Payment identity and recording origin
remain canonical; there is no second payment ledger or duplicated FX fact row.
Money and its frozen FX evidence share one row revision and transaction.

The original nine fields, including amounts, old currency/nulls, rate values,
recording Person and recording timestamp, are preserved. Existing precision,
FX target/direction and payment date stay unknown. An observed rate of one or a
currency matching today's Trip does not prove identity conversion. Neither the
current currency catalog nor created_at fills historical gaps.

New fields bind a frozen source minor-unit exponent, generated bigint minor
amount, server-owned payment revision, nullable actual `settled_on` date, note,
and explicit identity/manual/provider FX evidence. The source amount and rate
use unconstrained PostgreSQL numeric with explicit qualified bounds, preventing
typmod rounding before validation. Exact money/rates cross JSON as strings.
Payments remain positive directed transfers; signed refunds belong to expenses
and retain their negative payer/share contributions in settlement arithmetic.

Identity FX requires equal currencies/precision and rate one. Manual FX keeps an
optional effective time, including a genuinely unknown effective time. Provider
FX references the existing immutable pair/rate observation ledger; source,
target, frozen precisions and rate must match its actual observation. Provider
metadata is projected from that ledger, not copied from client labels. New FX
recording time is server-owned. Historical FX facts survive later catalog or
Trip-currency changes. Metadata-only edits preserve the original FX recorder
and recording time. They still advance the payment and collection generations.

New money requires a qualified source and current Trip target at recording.
New/reassigned participants must be active same-Family Trip travelers. Existing
archived or removed travelers remain in payment history and arithmetic.
Participant/recorder IDs cannot move into another Family while payments still
reference them. The B04d1 deletion protections remain intact. Payment identity,
created_at and original recording Person are immutable.

Legacy money cannot be silently replaced while marked unknown. A reviewed
command must explicitly qualify replacement provenance. Legacy metadata may be
annotated without inventing source precision or FX. A partially repaid debt is
represented by one or more actual payments; partial expense funding remains
outside the existing full-or-zero payer aggregate contract.

## Closed writers and explicit read authority

Legacy table write grants and the old `settle_trip_expense_flows` EXECUTE grants
are removed for PUBLIC, anon, authenticated and service_role. Existing SELECT
and RLS remain. Future payment writes require new retained commands with current
Auth/MFA, Family/Person/Trip permission, exact observation and idempotent receipts.
The owner-only row integrity trigger is not such a command. Owner SQL in the
qualification fixture tests invariants; it is not application write acceptance.

The new `get_family_settlement_snapshot_v1` is a read-only authenticated API.
Its definer wrapper delegates to a private owner-only reader with an empty or
catalog-only search path. Current private session/MFA and same-Family Trip access
are checked before and after collection. No private helper grants are added.
Payment command and native-control admission fields remain false.

A single Trip gate/root-row lock covers the existing complete expense snapshot
v3 and all payment states. The response binds the same actor/session, Trip
revision, expense cohort generation and payment cohort generation. Payment row
and collection revisions advance across monetary/metadata changes, including
ABA. Missing generation reset, live deletion and TRUNCATE are refused. Counts,
row material and final response bytes are bounded; no pagination/partial ledger
is returned as a complete settlement.

`family-backend/src/lib/costs/settlementSnapshot.ts` validates the full envelope,
exact row shapes, source minor amounts, frozen FX, dates/notes, scope, counts,
canonical identities and generations. Its owned reader reuses the established
source/actor/session/surface fence. It provides no raw-table or older-settlement
fallback. Client/repository/UI transport wiring remains part of full integration;
no new compiled App acceptance is claimed by this checkpoint.

The exact summary nets the complete expense basis and every recorded payment.
A repayment increases the sender's balance and reduces the receiver's balance;
it does not add another expense. Planned costs create no payable internal debt.
Unknown historical payment/expense FX or mismatched frozen targets make the
entire money summary unavailable. One-cent balances and overpayments remain
visible. Archived participants are not filtered from the vector.

EUR12.34 plus EUR0.30 at 1.25 USD/EUR remains USD15.81. A USD5 repayment leaves
USD10.81; another USD10.81 clears the balances; a further cent reverses a one-cent
debt. Larger-than-JavaScript-safe-integer money remains exact bigint strings.

## Legacy export compatibility and required next work

The previous builder serialized the entire payment table row. The migration
replaces only that exact named projection with a private legacy serializer.
Unchanged legacy payments produce the exact original nine-field JSON text for
versions 1–5. Existing stored export artifacts/downloads remain unchanged.

Once payment money/metadata/history changes, the older serializers refuse it
rather than omit new fields or emit bigint money as JSON numbers. B04d3's first
prerequisite is a new managed export version with complete exact payment
metadata, FX/quote closure and necessary original-operation history. Its request,
builder, SDK parser, managed download and restore/original-work boundaries must
be qualified before payment writes are admitted. This compatibility guard is
not the new lossless payment export.

Trip copy remains a planning template and does not copy settlement payments.
The payment model introduces no IndexedDB/native archive or queue format change;
archive/IDB18 and queue schema2 remain. Retained payment commands may require a
separately versioned original-work format and matching recovery qualification.

## Verification and rollback

The qualification uses only fresh synthetic actors/data on nonce-owned local
GoTrue/TOTP, PostgREST and PostgreSQL. Published expense seed commands use the
already-qualified explicit local FX/receipt preview; payment writes are owner
SQL fixture calls. Real HTTP reads test current MFA, cross-Family denial,
anonymous/service-role denial, AAL1 rejection and revoked signed sessions.

It verifies exact legacy preservation/serialization, qualified currency
precisions and large amounts, immutable provider matching, metadata/ABA clocks,
history retention, invalid-input rejection, no legacy write admission and
rollback drift guards. A real HTTP read waits behind a transaction changing
both ledgers and then sees both committed changes. The strict parser/netting
suite also runs directly against the actual returned HTTP cohort records.
All 67 database/service/rollback checks passed. The 59 parser/netting tests passed
against actual HTTP responses; the focused regression passed 299 tests in eight
files. Backend TypeScript, carryover and 74 source checks passed. Security advisors
remain unchanged, including the inherited synthetic pg_cron placement finding.
Owned services were retired; all preexisting containers remain preserved.

The guarded reverse is unused279 only. It validates exact functions/owners/ACLs,
registered triggers, original payment-row fingerprint and unused generation
state; it restores prior types, column comment, grants, functions and schema278
without changing original rows. Any committed payment/metadata mutation blocks
this reverse, preventing loss of new precision, provenance or notes. Failed
forward/reverse operations are atomic. Read-only inspection alone does not
consume the unused payment rollback. B04d1 history protections remain installed.

Local target is schema279 with 27 pending financial migrations. No hosted
Supabase setting, QA account, Cloudflare deployment or source publication is
changed. No user action is required for the next local work.

The implementation follows PostgreSQL's [stored generated-column rules](https://www.postgresql.org/docs/17/ddl-generated-columns.html)
and Supabase's [database function privilege guidance](https://supabase.com/docs/guides/database/functions).
