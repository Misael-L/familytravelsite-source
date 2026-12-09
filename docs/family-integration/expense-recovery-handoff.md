# B04b3c3a — local expense recovery journals

This is the local recovery portion of B04b3c3. Its parent remains in progress.
Production remains schema252 / Cloudflare `ba5c7ff6`; the prepared financial SQL
remains schema257. This unit changes no SQL, grants, hosted Auth, Edge Function,
source publication or website deployment. New functions require the existing
isolated expense qualification markers. No normal recovery/editor UI or default
authenticated transport is installed here.

## Acceptance leaves the active queue without losing the original

The existing shared command archive gains v13 and the `expense_commands` domain.
Older domains keep their prior formats unless expense records require v13;
subsequent writers preserve v13 even when merging another domain. A frozen v12
reader demonstrates that an older client keeps the unknown journal opaque,
blocks automatic interpretation and refuses to rewrite it.

An expense acceptance is preserved with its exact queued row, lossless row hash
and complete checked original outcome. Preserving the proof and deleting the
active row happen in one IndexedDB transaction. Proposed work has its own
`proposed` state; it is never represented as committed money. Accepted proposals
no longer block the next expense submission merely by occupying the live queue.
The journal continues to reserve every operation ID across command domains.

Original retention, current-session/source/Trip guards, exclusive cross-tab
ownership and complete-snapshot publication still precede retirement. Failed
reads, publication, journal persistence or changed rows preserve recovery work.
There is no optimistic financial insert/delete. Cache clearing may clear ordinary
cached rows while preserving journal metadata. Retained-work badges and the
existing original-work export continue to include journal-only records.

## Withdrawal and cold recovery

An explicit cancellation is durably armed before its authenticated request.
When the original acceptance was already known, its proposed outcome remains
inside the pending cancellation record. A lost withdrawal reply therefore does
not erase the decision or permit another expense save. Inspection is a read of
the original outcome, not an automatic resend or an instruction to cancel again.
An inconclusive proposed result keeps the withdrawal armed.

The expense session can rehydrate its original from a validated journal after an
actual database close/reopen. A successor sign-in can inspect/cancel using the
existing original-operation protocol, while preserving the original session IDs.
An archived save is never dispatched again. A known acceptance cannot regress to
unknown, receive another proposal ID, change its terminal result or replace its
receipt. Every recovery still needs current authenticated outcome/snapshot reads
through the supplied transport; a journal is not current authorization or current
financial state.

The read guard has a narrow expense-journal exception for the exact pending
withdrawal being confirmed. Its original, receipt, row hash and unchanged journal
entry are checked. Other pending work remains blocking, and a changed journal
invalidates the lease. Shared booking/file/stay/governance response dialects keep
their own checks.

## Explicit preservation export/restore

The dedicated `family.expense-recovery.v1` file uses the existing lossless typed
framing and SHA256 integrity checks. Exact monetary strings, original scope,
present undefined metadata and negative zero survive round trips. It is bounded
by byte, node, depth, row and shared-journal limits. The existing credential and
nonplain-data screen is reused without redacting the original.

Export selects the captured account/Family/person/server/Trip and native Trip
mapping. Restore requires the same ownership and mapping, allowing a successor
session but never rewriting the original session. It refuses unknown formats,
malformed hashes/proofs, duplicate or cross-domain identities, conflicting local
decisions, active Trip work and changed owner/view/transaction snapshots.
Unknown future journals remain untouched.

Restore merges preservation entries atomically. It does not add executable queue
rows, publish cached expenses, replay network requests, grant permission or use
an imported receipt as evidence of current server state. A self-consistent file
hash is only an integrity check. Recovery on a device with a different native
Trip mapping is deliberately refused until an explicit mapping migration is
qualified. The generic original-work archive still preserves all supported
originals/binaries; this dedicated file covers expense command journals only.

## Qualification boundary

Tests use Dexie with fake IndexedDB, synthetic SQL expense fixtures, modeled
authenticated ports and synthetic Web Locks. They exercise real database
transactions/reopen/export/restore and request adapters within that environment.
They do not establish real-browser cross-tab behavior, real GoTrue/PostgREST
authorization, normal startup discovery UI or a fully functioning expense editor.
See `evidence/trek-521/b04b3c3a-expense-recovery.json` for accepted checks and exact
source bytes.

## Remaining B04b3c3

- B04b3c3b: actual authenticated command/reviewer ports, retained review originals,
  native controls and normal startup discovery/recovery integration. Keep
  current Auth/person/source/session/view fences on success and failure.
- B04b3c3c: complete exact Family export format and readers, including normalized
  items/participants and authorized financial original/proposal/review/copy
  provenance. The existing raw financial-table JSON is not this contract.
- B04b3c3d: owned real-service and real-browser qualification of the complete
  command/review/archive/export flows, cold recovery and private ownership.

B04c–e financial display/editor/receipts/FX/settlements and paired rollout remain
after those checks. A fresh production recovery capture still precedes rollout.
TREK v5.2.2 remains deferred. No outside-chat action is required for the next
local integration unit.
