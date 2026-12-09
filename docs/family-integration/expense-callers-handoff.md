# B04b3c2 — exact expense cross-callers and reviewer contracts

This is a closed local schema257 candidate. Production remains schema252 and
Cloudflare `ba5c7ff6`; no migration, API grant, hosted setting, source publication
or website deployment is performed by this unit. B04b3c remains incomplete until
the archive and actual authenticated callers in B04b3c3 are qualified. The final
evidence is `evidence/trek-521/b04b3c2-expense-callers.json`.

## Trip copy is a new planning budget

The confirmation dialog excludes member assignments and resets copied bookings
to pending. Copy therefore retains expense names, categories, exact prices,
currency, recorded exchange rate, dates, notes, order and mapped destination
bookings. It creates new expense identities as unallocated version2 budgets.
It does not carry shares, payers, ticket assignments, settlements or source
financial commands/receipts into the new Trip. The English confirmation now
explicitly says that splits and payments reset.

Original financial aggregates remain unchanged on the source Trip. The source
expense revision and complete-state SHA256 are retained in immutable private
copy provenance, alongside the exact resulting template. The existing copy
receipt binds that provenance to its actor, operation, source and destination.
The provenance references historical expense identities without cascading live
header foreign keys. Its parent copy receipt cannot be deleted while referenced.
Copy retries return the original receipt without creating another budget.

A new budget uses the current qualified currency exponent. An exactly
representable historical decimal price is preserved at that exponent; a lossy
precision change refuses the complete copy transaction. Historical source units
are never rewritten. This is distinct from migrating the source's financial
history or transferring payer contributions.

## Booking and legacy proposal writers

`trip_expenses.reservation_id` now uses `ON DELETE RESTRICT`. A booking deletion
cannot invoke an implicit financial unlink through the old `SET NULL` action.
The pinned booking dependency inventory is updated for that exact relationship.
Booking Trash still retains its expense link, amounts and allocations. A fresh
observed expense replacement can explicitly unlink/relink an active booking.

The generic partial numeric expense branch of `apply_trip_change_op_v1` is
retired. New/edited legacy expense drafts are refused at the table boundary.
Existing legacy drafts remain readable and their owner may delete them; no
draft or pending request is silently converted, accepted or discarded. Existing
generic non-expense branches are preserved. Application table writes remain
closed by schema254, and actual native writers still need B04b3c3 transport
wiring. No raw SDK unlink/upsert is qualified as a new expense command.

## Closed public/reviewer interfaces

Seven empty-search-path definer interfaces delegate to the existing checked
current-session command, original-outcome, review, review-outcome and proposal
readers. All new routines are owned by postgres and ungranted to PUBLIC, anon,
authenticated and service_role. Context/native admission stays false. Their
presence does not establish HTTP, GoTrue or UI compatibility.

The shared TypeScript review contracts parse actual PostgreSQL responses. A
proposal exposes its business original without its author's Auth scope. The
reviewer's current scope is validated separately; it is never substituted into
a retained author command. Receipts are bound to the review operation, proposal,
checked request hash, original expense/action and observed revisions. Successor
sign-ins may inspect a matching outcome, while foreign account/Family/Trip/person
outcomes and malformed/number-valued money are refused. These are typed wire
contracts; there is no default reviewer dispatch runtime or transport installed.

The install record pins the exact three replaced routines and booking FK before
and after installation. Unused rollback requires the exact closed generation,
no use/provenance and unchanged routine authority/bytes and relationship. A used,
granted, altered, dependent or later generation cannot be removed by this recipe.

## Provenance and recovery

The immutable imported manifest is unchanged. The origin guard permits only the
exact config path in addition to its existing function paths. Five reversible
patches record already committed Storage config/worker/docs/tests. A separate
release257 inventory records the previously omitted booking/file/cleanup and
closed expense migrations, without rewriting consumed release records.

The full local restore replays schema252–257 from the captured schema251 recovery
generation. It binds its exact executable sources and verifies
all original columns and duplicate multiplicity, roles, sequences and settings,
and checks injected failure, real command/snapshot behavior and exact unused
rollback. Synthetic Auth/session/financial records roll back; only the owned
offline RAM container is removed. This is not a managed-platform restore or real
GoTrue/PostgREST qualification. Intermediate source-changing development runs
remain rejected evidence; only the final source-stable proof is accepted.

The private source working directory contains local CLI linkage. Import-origin
qualification is also run from a clean private source checkout without that
untracked linkage. Website source export excludes private backend code, raw
patches and migration inventories under exact hash records.

## Next unit and release prerequisites

B04b3c3 must implement durable proposal/terminal journals, original export/restore
and startup recovery, actual authenticated command/reviewer ports, native controls
and owned real-service flow qualification. Accepted proposals must leave the
active mutation queue without losing their exact original proofs. Retain the
existing current-owner, session, private-device and guarded-publication fences.

The Family export builder also needs explicit exact-finance coverage before
admission: its existing raw header/share/payer JSON does not include the new
normalized item/participant tables, and JSON numbers cannot be the exact-money
transport. Qualify the complete financial export format and its readers in
B04b3c3, including retained proposal/review/copy provenance where authorized.
Private full PostgreSQL backups already preserve these relations; that does not
qualify the application's Family export format.

B04c–e still cover receipts, exchange rates, settlements, exact display/editing,
full product/browser acceptance, a fresh production recovery capture and a paired database/website release. TREK
v5.2.2 remains deferred. Nothing in this unit enables a normal expense UI or
claims the complete financial product is finished.
