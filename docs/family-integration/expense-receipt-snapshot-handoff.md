# B04c2a — complete receipt-aware financial read

B04c2 is in progress. The complete read is a prerequisite for receipt command
reconciliation; it does not finish receipt commands, uploads, copy or export.
Continue with B04c2b observed receipt originals and proposal/review recovery.
B04c, full Costs UI admission and the paired production release remain open.
TREK v5.2.2 remains deferred.

## Separate versioned contract

The new `get_family_expense_snapshot_v2` returns the complete financial cohort
and every current receipt association in one Trip-locked read. `counts.receipts`
and the canonical `(expense_id, file_id)` list are part of the same collection
generation as the exact financial headers and components. Attachment times are
UTC strings with six fractional digits. A document can support multiple expenses
on the same Trip; repeated associations, orphan expense IDs and wrong-Trip
financial rows are invalid.

The payload contains association facts only: expense ID, file ID and attachment
time. It adds no file name, object path, Storage existence claim or signed URL.
File metadata and download authorization remain in the existing file protocols.
An unavailable Storage service must not silently remove a financial association.

The new SQL reader is derived from the exact hash-pinned260 financial reader.
The migration checks every derivation anchor once, creates a separate function,
and preserves the prior financial logic, current Auth/MFA/Family checks, Trip
lock, final scope check, 20,000 combined-row limit, 4MiB material preflight and
8MiB wire limit. It adds receipts to both the row and material bounds. The old
reader and all other predecessor routines/ACLs remain unchanged.

The SDK validates the full v2 envelope and receipt relationships, while reusing
the existing exact financial validator internally. It never accepts a v1
response as receipt evidence. It returns a deep-frozen copy only after the
existing source/actor/session/Trip fence succeeds. Each concurrent read owns its
own parsed response; a later Trip response cannot replace an earlier one.

Both SQL functions remain ungranted to anon, authenticated and service_role.
The private installation record has RLS and no application grants. The response
still says `commands: false` and `native_controls: false`. The SDK is not wired
into ordinary application startup or a default RPC adapter in this unit.

## Compatibility and retention

Version1 read, copy and financial export still refuse affected receipt-linked
Trips/Families. A new read does not remove those historical protocol boundaries.
Schema260's same-Trip FKs, explicit-detach requirement, cleanup reference check,
file mutation guards and observation clocks stay in force.

Successful use marks the new reader generation. Unused rollback checks the exact
schema generation, function definitions, owners, ACLs and installation table
authority. Used, granted, dependent or later generations refuse rollback. A
successful unused rollback removes only the261 reader and its install metadata;
it preserves schema260 and every receipt association.

## Next integration

B04c2b must preserve immutable attach/detach originals, original session and
operation ownership, file and expense observations, current financial and file
authority, and separate author/reviewer identities. Prefer versioned financial
command handling that reuses the existing journal over a second contradictory
expense representation. Inspect the existing journal constraints and dispatch
guards before choosing the exact implementation. Keep historical v1 originals
valid under their original contracts.

Pending proposals and uncertain originals also need explicit retained file
references before any link is published. Include those references in Trash and
cleanup barriers; the current published junction cannot protect an uncommitted
or proposed association after its uploaded file moves to Trash.

A snapshot is current published state, **not proof of an original operation's
outcome**. An absent link can follow a committed save and a later detach. Upload
cleanup must reconcile the retained original and its authoritative outcome before
any destructive action; a timeout, exception or missing current link is not
permission to delete a file. The existing `saveWithReceipts` cleanup behavior
must stay outside newly admitted Family receipt flows until that is qualified.

Then qualify receipt-aware copy and managed exports, and the full upload/save
recovery path. Resolve copy semantics against the actual confirmation UI: source
file IDs cannot simply be attached to another Trip. Extend the versioned file
lifecycle context so it recognizes financial holds before opening ordinary receipt
editing, Trash or purge controls. Database refusal alone is not complete UX.

## Evidence boundary

The evidence JSON binds the final owned offline RAM rehearsal and source hashes.
It uses the existing approved schema251 recovery capture and exact forward prefix;
it is not a fresh hosted backup or a managed-platform restore qualification.
Synthetic Auth sessions, Storage registrations, expenses and receipts roll back.
The concurrency check first proves the fixture did not already own the Trip key,
then proves the actual empty v2 reader acquires it and a competing mutation-key
session waits. Nonempty complete cohorts are separately tested without a timing
hook or modified function. No Storage HTTP race or browser editing is claimed.

The final evidence also records SDK tests against the actual synthetic SQL wire,
original-data preservation, predecessor expense/retention regression checks,
rollback checks, backend TypeScript and source carryover validation.
All 147 SQL checks, 71 SDK tests and 49 source-boundary tests pass. The cold
rehearsal preserves 306,109 original rows across 321 full-column projections,
including duplicate multiplicity, roles, sequences, configuration and the
existing backup. Every predecessor function and ACL remains unchanged. The
unused rollback restores schema260 exactly and the owned RAM database is removed.

Production remains recorded as schema252 / Cloudflare `ba5c7ff6`. Financial
migrations253–261 remain local and uninstalled. No hosted migration, Auth/Storage
setting, QA account, source publication or Cloudflare deployment changes here.
