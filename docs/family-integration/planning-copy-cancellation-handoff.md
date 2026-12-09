# Explicit unseen-copy cancellation — B04e local checkpoint

Schema293 adds a terminal cancellation for an unapplied planning copy. The
`costs.planning_copy` rollout stays disabled by default; no ordinary website or
native control is enabled. This local checkpoint does not change Cloudflare or
hosted Supabase. B04e remains in progress and TREK v5.2.2 stays deferred.

## Terminal behavior

The new version2 outcome RPC takes the exact original command and an explicit
boolean cancellation choice. Ordinary inspection is read-only. An unseen original
returns `unknown` with neither a copy acknowledgement nor a cancellation receipt.
Explicit cancellation reserves that account/operation permanently, returns
`cancelled` and creates no Trip, copied budget, receipt or planning effect. A copy
that already committed returns its exact retained acknowledgement, including when
the caller asks to cancel; stopping an unseen operation never undoes a saved Trip.

The first cancellation requires a live private AAL2 session, current source Trip,
Family and Person access, current Trip/Costs proposal authority, and the existing
FX/planning/copy gates. It can stop an original from an older sign-in of the same
account and Person. Source money/counts may have changed or expenses may have been
deleted. The cancellation does not recapture, rebase or execute that stale source.
The original supplied to the cancellation API is not accepted as proof that its
financial snapshot was ever applied or verified by the server.

Known outcomes remain inspectable after write gates close or a successor sign-in.
Another account, foreign Family, changed Person, suspended membership or revoked
session cannot inspect them. Changed originals cannot reuse a cancellation key.
Current access is pinned and rechecked after waiting on the source Trip lock.

All supported copy routes and cancellation serialize on the same account/operation
lock before the Trip lock. Immutable namespace guards protect the planning
original and older copy receipts. A late old copier refusal rolls its whole
transaction back. Competing copy/cancel requests settle to one terminal result;
identical repeated cancellations return the same receipt. The older outcome
reader refuses a cancelled key instead of incorrectly reporting `unknown`.
Late failures and omitted cancellation rows cannot report a successful stop.

## Data model and preservation

Cancellations are a separate immutable relation. The existing completed-copy
original/result foreign-key closure is unchanged. A cancellation pins its actor
and source Trip through indexed Family-aware foreign keys. Its normalized identity
is the account/operation key. Historic original and cancelling sign-in IDs are
recorded without foreign keys to live sessions, so sign-out and session cleanup
remain possible.

The terminal stores the SHA-256 of the exact PostgreSQL canonical JSON command,
its actor/Family/Person/source identity and sign-in/timestamp evidence. It stores
no unapplied command body, allocation participants, destination or invented
financial state. This avoids retaining another complete source snapshot solely to
stop an unseen request, and permits cancellation even after historical source
participants are no longer present. The full original remains a requirement of
application-owned recovery; application journals/cold recovery are the next unit.
The digest is opaque evidence, not a replay credential or a signature proving an
external export file's authenticity.

Preserve-only export13 (`family.financial-export.v12`) adds requester-owned
cancellation evidence, explicitly marked `command_sha256_only`. Another export
manager receives no other account's cancellation digest or sign-in history.
Published completed-copy business keeps its existing privacy rules. The same
export worker/private Storage path is used. Older completed artifacts retain their
bytes; new older-generation jobs refuse to omit cancellations. Shared generation
locks block cancellation while an older export job is queued/processing.
Format13 jobs can coexist with new cancellations and copies. A download link's
existing expiry is unchanged; a revoked session cannot obtain a new link.

The new export reader validates an owned format12 compatibility view, then checks
all cancellation identities, ownership, timestamps and digests and refuses a key
that also belongs to an owned completed copy. It returns the complete frozen
format13 document unchanged. No restore writer or financial effect is invented.

Private tables have forced RLS and closed grants. New private helpers are
invokers; only narrow authenticated RPC wrappers use the existing definer
boundary. Unused rollback verifies functions/owners/grants, guards, constraints
and indexes and restores exact schema292. Used cancellation or export13 requires
forward recovery. Predecessor migrations and the copy feature rollout are
unchanged.

## Client and remaining work

The new client separates `inspect` and `cancel`; it sends an explicit boolean,
retains the exact original, and never automatically retries a lost response.
Source/account/Family/Person/Trip/surface/session/lifetime fences run before and
after successful or failed I/O. A successor sign-in may explicitly cancel; a
sign-in change during the request invalidates its result. Native inspection is
available while native cancellation is refused before dispatch. A response to
cancellation that still says `unknown` is rejected. A lost reply can be inspected
with the same original, without generating a replacement operation.

All 58 owned service checks and 2,003 backend tests in 47 files passed. The
115 new client/export tests also passed against actual service bytes; overlapping
runs are not additive. Both TypeScript checks, targeted formatting, 74 source
preservation checks and backend carryover passed. All 432 advisor entries,
including duplicates, are unchanged. Exact source hashes and owned-service cleanup
evidence are in the checkpoint receipt.

Next: connect source-owned application journals and cold recovery, copy and
Persons/Days controls and derived estimates; finish remaining Costs parity and
localization. Exact compiled whole-App desktop/phone flows, competing tabs,
interrupted publication, history/capacity qualification and paired rollout remain.
IndexedDB18, archive19, queue2 and the 8 MiB original/result/export bounds stay
unchanged. The new standalone client and export reader do not qualify those
remaining application flows.
