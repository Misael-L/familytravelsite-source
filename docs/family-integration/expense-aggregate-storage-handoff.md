# B04b1 — exact expense aggregate storage

B04b is in progress. This unit supplies the canonical aggregate model and an
owner-only atomic persistence core. Original-operation receipts, current Auth and
governance checks, public coherent reads, SDK consolidation and UI integration
remain subsequent units. Schema254 is local; production stays at252.

## Current contracts

The actual editor supports a single payer, balanced multiple payers, nobody
paying a planning entry, equal/custom/ticket splits, refunds and expenses without
split participants. It does not support a partially funded payer list. The core
therefore accepts either no payers or contributions that exactly cover the total.
It keeps explicit zero contributions when the complete list balances.

The inspected production predecessor has one qualified-currency expense, no
populated ticket JSON, no zero total, no mixed implicit/explicit shares, no
unbalanced payer/custom share groups and no negative implicit equal split. All
inspected share/payer identities belong to the expense's Family. These aggregate
facts identify the current migration path; they do not qualify the entire UI.

## Model and atomic core

`20261205235701_family_exact_expense_aggregates.sql` evolves the existing
`trip_expenses`, `trip_expense_shares` and `trip_expense_payers` tables. Each has
one stored exact decimal amount and a generated bigint minor-unit representation.
An explicit exponent binds the expense's historical currency precision; child
exponents are bound to the parent with composite foreign keys.

Unconstrained `numeric` avoids PostgreSQL rounding input before validation. The
generated columns call the strict B04a parser, which rejects unsupported
precision, non-finite values and bigint overflow. Generated minor units cannot
diverge from the stored decimal. Keeping the existing decimal field names also
limits migration changes to existing read projections. Independently writable
duplicate amount columns would weaken that invariant.

An equal share remains implicit membership. Custom and ticket shares store exact
allocations. The header records `unallocated`, `equal`, `custom` or `ticket`
explicitly. Deferred aggregate checks require complete payer/custom totals,
compatible modes, bounded arrays, assigned ticket items and ticket allocations
that match the recorded shares.

Ticket data now lives in `trip_expense_items` and
`trip_expense_item_participants`. Composite foreign keys prevent assignments from
referring to another expense's item or participant. The empty legacy
`ticket_lines` column remains temporarily for read compatibility and will need
an adapter projection. A changed predecessor containing populated legacy ticket
JSON is refused for explicit conversion; it is never silently discarded.

`family_auth.replace_expense_aggregate_v1` locks recovery/Trip, actor, header and
children in that order, validates the complete desired aggregate, retains
eligible former participants, checks same-Trip active reservation links and
replaces all child relations in one transaction. It participates in the inherited Trip revision, which coalesces writes once
per transaction. B04b2 adds an independent expense revision after identifying
that distinction. A failure after replacing the header/shares restores
the old aggregate and Trip metadata. Its caller remains responsible for governed
authority, exact observations, no-op semantics, original receipts and a single
audit entry.

`expense_aggregate_state_v1` reads under the same lock order and emits money as
strings, including effective equal allocations. It supplies a private coherent
primitive for the future observed command/context API. It is not a public reader.

All eight new functions are invoker-only and have no PUBLIC, anon, authenticated
or service-role execution grant. The two new public relations and private
first-use marker have RLS and no application table grants. Piecemeal header,
share and payer DML grants are closed. No public RPC or frontend control is
enabled by this migration.

## Existing rounding and retained identities

Saved equal expenses use the actual Family settlement engine's uppercase UUID /
31-bit hash rule. New aggregates use the B04a signed allocation rule. An
`allocation_version` preserves the prior rule when editing only metadata. A
changed amount, currency or participant set constitutes a new financial
allocation. A 90-case oracle is generated independently from the current legacy
TypeScript engine and checked against the PostgreSQL compatibility function.

Currency is required, and currency/creator/share/payer references use deferred
NO ACTION foreign keys. Archiving a Person remains possible. A hard delete must
reconcile financial references explicitly; it cannot erase share or payer rows
through the inherited CASCADE behavior. Deferring the check permits a separately
authorized complete aggregate/family removal to resolve every reference in one
transaction.

The first-use marker becomes durable with the first successful core write. The
unused rollback refuses later use, later migration/admission, normalized item
data, incompatible precision or dependent objects. It restores the actual
predecessor catalog, including its absent legacy column comment. An old source
migration's comment is not substituted for the inspected catalog.

## Qualification

The new rehearsal restores the verified schema251 backup in a fresh bounded-RAM
PostgreSQL17 instance, replays the exact252 and253 SQL/receipts and preserves the
original columns, duplicate counts, sequences, roles and configurations. It
checks failed migration atomicity, SQL behavior, the independent legacy oracle,
competing writer/reader blocking and unused rollback. No hosted requests, Auth
impersonation, public ports, image pulls or background jobs are involved.

The backup predates normal cleanup activation; this does not reproduce its live
scheduler or qualify a managed-platform restore. All first-generation failed
rehearsal outputs remain unpromoted. The current result is recorded in
`evidence/trek-521/b04b1-expense-aggregate-storage.json`.

## Next dependencies

1. **B04b2:** current private session/MFA and Family/person scope, Direct/proposal
   authority, observations covering all aggregate facts, immutable original
   receipts, atomic cancellation/outcome recovery and one audit entry.
2. **B04b3:** consolidate the actual SDK paths and qualify coherent reads/caches,
   string money and historical allocation versions. Reconcile all database
   callers, particularly Trip copy and generic booking/proposal paths, before
   rollout; old callers cannot be assumed compatible with the closed new model.
3. **B04c–e:** same-Trip receipt associations and retention, explicit recorded FX
   provenance, payments/settlement, UI/native recovery and complete real-service
   acceptance followed by the paired release.

The storage core validates a supplied rate but does not establish its provenance
or qualify settlement conversion. No release may enable it before the remaining
contracts have been verified. TREK v5.2.2 remains deferred.
