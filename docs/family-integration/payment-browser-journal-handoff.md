# Payment browser journal — B04e local foundation

B04e has started. This checkpoint supplies durable storage for the four locally
qualified payment protocols: individual Direct commands, quick/all Direct batches,
individual payment governance and settlement governance. It does not connect the
ordinary Costs controls or startup inspector yet. Those remain the immediate next
work, followed by coherent current-balance publication, real desktop/phone product
acceptance and the paired rollout. TREK v5.2.2 remains deferred.

## Storage and outcomes

`paymentOriginal.ts` uses the existing source/account-owned IndexedDB and retained
Trip queue. The original contains the exact source, actor, original sign-in,
Family, Trip, observed financial generations and intended command. Author,
reviewer and withdrawal originals keep their own SDK dialect and independently
scoped proposal descriptor. Strict SDK parsers validate JSON round trips. These
modules perform no network I/O and grant no permission to dispatch or replay.
The eventual command session must retain successfully before its first request.

`paymentArchive.ts` reads queue and preservation metadata together. Cancellation
intent is recorded before the caller may send cancellation. An unknown outcome
cannot erase the live original or resolve that intent. Only a checked known
outcome atomically records its exact original/row hash/proof and removes the live
queue row. Changed snapshots, source/account switches, malformed rows, wrong
proofs, competing transactions, capacity overflow and failed disk writes refuse
without losing the original. The original account must be opened to inspect its
journal; a read-only entry retains the existing opaque original-work export path.

A proposal-save outcome remains `proposed` for that immutable operation. Review
and author withdrawal have separate originals and receipts. Saving a proposal
must never be presented as completing a payment, and cancelling the save operation
must never manufacture a withdrawal. All known operation receipts are immutable;
reinspection under a successor sign-in may confirm the same receipt without
rewriting its original proof. This is storage qualification, not qualification of
an authenticated successor request or the complete recovery UI.

## Compatibility

The shared preservation envelope gains `family.original-command-archive.v19` and
four named domains. Empty or older-only journals keep their exact earlier format
and bytes. Once a v19 domain has been used, unrelated transitions or removing its
last entry cannot downgrade the envelope. Frozen v18 readers reject interpretation
and preserve the complete unknown journal. Cross-domain operation reuse refuses.
Prior originals, proofs and lossless metadata remain untouched.

Physical IndexedDB remains version18: no object store or index changed. The
mutation queue wire schema remains2. Archive19 is a separate compatibility
boundary, not a physical database upgrade. Generic sync/retry/discard cannot send
or remove these retained commands. Journal reads and checked-outcome preservation
have no new-write feature-gate dependency. The shared journal's existing 1,000-row
and 24 MiB limits remain enforced; this checkpoint does not qualify a larger or
paged managed financial export.

## Verification and remaining work

83 new tests cover protocol originals/receipts, reopen, cancellation intent,
successor-scoped outcome validation, immutable results, queue protection,
concurrent storage decisions, source switches, tampering, disk rollback, capacity
and old-reader behavior. The combined regression selection passes 289 tests in
nine files, including the existing FX session and original-work export suites.
Client TypeScript, targeted lint (zero errors; inherited and test-style warnings
remain) and the 74 source-preservation checks pass. Fixtures are synthetic bytes
captured by earlier local service qualifications. This checkpoint makes no new
hosted or real-browser acceptance claim.

Next, bind these journals to a captured browser command session and the startup
recovery surface. Keep authenticated session/source/Trip/layer/view ownership
checks before and after every await, and make retry explicit. Successor sign-ins
may inspect/cancel old originals, never redispatch them. Recheck closed-write-gate
outcome access, competing tabs, lost replies and failed coherent reads. Publish a
fresh validated settlement snapshot before reporting refreshed balances; an
acknowledgement is historical evidence, not the current balance read. Preserve
known originals if publication is interrupted. Then complete ordinary Costs and
review controls, compiled-App acceptance, export history/capacity and rollout.

SQL schema284 and the 32 pending financial migrations are unchanged. No backend,
Edge Function, hosted setting, source publication or Cloudflare deployment changed.
B04e and B04 remain incomplete; normal/native financial admission is still closed.
