# B04b3c3b — durable expense reviewer recovery checkpoint

This checkpoint completes the durable reviewer original/journal/runtime portion
of B04b3c3b. The unit and parent remain in progress. It follows the authenticated
transport checkpoint `2ca4b3acb`. Production remains schema252 / Cloudflare
`ba5c7ff6`; schema257 is local preparation with five pending financial migrations.
No SQL, grants, hosted Auth, Edge, publication or website activation changed.

## Independent reviewer originals and journal v14

Expense reviews have their own queue namespace, typed original and response
contract. The original captures the reviewer operation/scope/decision plus the
proposal's unchanged author business original. It never substitutes the reviewer
scope into an author command. Generic queue replay explicitly holds this namespace,
even after IndexedDB reopen. No numeric expense writer or generic staging fallback
is involved.

The shared preservation journal adds v14 and `expense_reviews`. Older domains
keep their exact prior bytes and valid states. Review-only `superseded` is distinct
from `committed` and `cancelled`; the older protocols cannot acquire that state.
For this domain, committed means that this reviewer decision was accepted: its
proof separately preserves whether the business proposal was approved or rejected.
A superseded review has no fabricated approval/rejection/cancellation receipt.

Frozen v13 code retains v14 opaquely, blocks pending interpretation and refuses
to rewrite it. Current writers preserve v14 when merging any other domain, even
if review entries become empty. Operation IDs remain reserved across all journal
domains, and row hashes, total size/row limits and unknown-format preservation
remain in force. The generic retained-work export and cache clearing preserve
review journal entries. The earlier dedicated expense-command recovery file
still covers expense commands only; it is not a full financial/reviewer export.

## Dispatch and uncertain outcomes

A new review requires its captured unresolved proposal and current native review
admission. The exact original is retained before the first authenticated request.
A fresh checked detail read then rechecks current permission, native admission,
author business/hash/scope identity and the original approval observation. A stale
approval is refused; rejection may address changed current financial state while
preserving its captured business original.

Plain repeated submission only inspects a retained attempt. Only explicit retry
may resend an unknown, live, un-cancelled original, under its original sign-in.
A successor sign-in can inspect/cancel an older operation without rewriting the
original scope; it cannot replay that review. Archived originals are never sent
again. Source, account, Family, person, session, Trip, layer, identity mapping and
private writable-session checks cover the asynchronous path and both outcomes.

Explicit cancellation first creates a durable pending journal record. It stops
only an unreceived reviewer operation. It never rejects, approves or withdraws the
author's proposal. A lost cancellation reply preserves the pending cancellation
and original row. Later inspection does not resend cancellation; unknown remains
blocking, while cancelled/committed/superseded outcomes can be reconciled through
a fresh read. A terminal proof cannot regress or be replaced by another receipt.

## Complete publication and shared read ownership

Every non-unknown outcome requires a complete current exact expense snapshot and
the caller's complete Trip publication. The review receipt's nested author result
supplies its original IDs and minimum revisions; it is never interpreted as a
native optimistic row or current financial permission. Failed reads, stale
snapshots, changed rows, failed publication or journal writes preserve recovery.

The shared read guard gains a review-specific confirmed-result entry point. Its
narrow pending-cancellation exception binds the exact reviewer original, checked
outcome, unchanged journal row and lossless hash. Other pending Trip work remains
blocking. The exclusive queue lease stays held through staged publication,
proof persistence and live-row retirement. Terminal proof plus row retirement
are committed atomically. Repeated successor inspection preserves the historical
original/proof bytes.

## Actual authenticated adapter and remaining boundary

The existing selected-Trip authenticated workspace now exposes retained review
submission/retry/inspection/cancellation through this runtime. Preparing a new
review requires the actual detail object read by that workspace; a copied or
caller-supplied detail cannot open the new-command path. A separate complete
review publication callback is mandatory before this host will dispatch. Its
historical outcome reader remains read-only.

Qualification uses the actual SDK wrappers and website adapter, Dexie with fake
IndexedDB, modeled RPC/Auth responses, modeled complete-publication callbacks
and synthetic Web Locks. The frozen-parser compatibility check is against exact
committed predecessor code. These tests do not prove live GoTrue/PostgREST
permissions, actual browser cross-tab coordination or production/native UI
acceptance. SQL/native admission remains closed and normal startup does not
install this adapter or reviewer controls.

Continue B04b3c3b with actual complete cohort publication, typed native financial
controls and normal startup discovery/cold recovery. The current workspace still
requires a selected Trip; this checkpoint does not qualify a cold-start interface.
B04b3c3c managed Family financial exports/readers and B04b3c3d owned services/browser
acceptance remain, followed by B04c–e financial editor, receipts, FX, settlements
and paired rollout. TREK v5.2.2 remains deferred. No outside-chat action is needed.
