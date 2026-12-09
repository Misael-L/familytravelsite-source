# B04c1 — receipt association and retention foundation

Continue B04c with versioned receipt commands and complete reads, then recorded
FX provenance. B04c, the full Costs flow, ordinary financial admission and the
paired production release remain incomplete. TREK v5.2.2 stays deferred.

## Storage design

`trip_expense_receipts` is a normalized junction between existing expenses and
registered `trip_files`. Composite foreign keys enforce both endpoints on the
same Trip. No second upload, object path, duplicated file metadata, new bucket or
legacy-data conversion is introduced. A file may document multiple expenses;
each expense/file pair is unique, with at most 128 receipts per expense.

The existing generic `trip_file_links` has location/place/reservation/day target
semantics embedded in its version1 lifecycle and command contracts. Extending
its target union in place would mislabel an expense as a day in those contracts.
The financial junction keeps that historical protocol intact and gives receipts
their own explicit financial lifetime. It still references the existing file
identity, permissions and cleanup machinery.

The closed table has RLS and no grants to anon, authenticated or service_role.
Only owner-side preparation can write it; this is not application admission.
Its fixed private guards take the existing Trip recovery advisory lock, then the
Trip, expense and file locks. Attachment requires an active Trip, a same-Trip
expense, an active registered file, no pending cleanup job and no retained
deletion barrier. Association identities cannot be edited or truncated.

Attach and detach advance the expense and collection clocks through the existing
child trigger, invalidating old observations even after detach/reattach. Amounts,
currency exponents, booking references and recorded scalar rates are untouched.
Committed use permanently closes the unused-generation rollback, even if all
associations are subsequently detached.

## Retention and compatibility

Expense deletion and file deletion, Trash, purge admission and changes to file
identity, path or size require explicit detachment. Star and description edits remain
available. The existing Storage cleanup reference check now includes financial
receipts; its existing locking and retained-path barrier remain in force.

Version1 exact snapshots, copy and managed financial export refuse an affected
Trip/Family rather than silently omit its new receipt evidence. Unaffected Trips
keep their historical contracts. These refusals are deliberate temporary
integration boundaries, not completed product behavior. No normal writer can
create a receipt association in this generation.

The next unit must introduce versioned command originals, observations, proposal
review and coherent receipt-aware reads/copy/exports. Preserve every old original
and its historical dialect. Qualify cold reload and uncertain upload/save results
before changing `saveWithReceipts`: a failed HTTP reply alone is not evidence
that an expense or receipt link failed to commit, and must not authorize deleting
the uploaded file. Do not open the ordinary editor, cleanup policy or a hosted
grant as a shortcut.

## Qualification and rollout boundary

The evidence JSON records the exact final rehearsal and source hashes. Its
fixture uses a new bounded-RAM offline database restored from the existing
approved schema251 recovery capture, then replays the qualified prefix through
259 and the new260 migration as the nonsuperuser managed owner. All modeled
sessions, Storage registrations and financial test records roll back.

Qualification covers original full-column preservation, receipt constraints,
retention, clock invalidation, predecessor expense behavior, injected migration
failure, and unused/used/admitted/dependent/later-generation rollback behavior.
All 169 SQL checks, 51 SDK tests and 49 source-boundary tests pass. The cold
rehearsal preserves 306,109 original rows across 321 full-column projections,
including duplicate multiplicity, roles, sequences, configuration and the
existing backup. Two concurrent SQL sessions confirm that receipt writes hold
the exact Trip cleanup key. The unused rollback restores schema259 exactly;
used, granted, dependent and later generations refuse rollback atomically.
It does not claim real GoTrue, Storage HTTP, browser receipt editing, a managed
platform restore or a production release.

Production remains recorded as schema252 / Cloudflare `ba5c7ff6`. Migrations
253–260 remain local and uninstalled. No hosted setting, migration, deployment,
source publication or QA-account change is part of this unit.
