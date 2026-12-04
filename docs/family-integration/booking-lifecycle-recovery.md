# B02f3b: retained booking lifecycle recovery

This is a local client/adapter candidate on top of the B02f1/f2 private command
protocol and B02f3a read/compatibility boundary. It does not enable native
controls, install the lifecycle API handler in the normal adapter, grant a
public SQL RPC, deploy a migration or change hosted data.

## Originals and decisions

Lifecycle writes and review decisions share one operation namespace. Both use
queue schema19 and the `booking_lifecycle` domain of original-command archive
v10. The queue holds the complete original envelope, source, actor/Family/Person,
original session, observation and optional display name. Review originals bind
the visible proposal UUID, digest, author, booking, action and submission
operation without retaining another actor's private session or notes.

An original is persisted before any dispatch. The handler requires an explicit
candidate option, complete POST shape, exact idempotency header, correct
command/review route, original source and current published Trip scope. It
checks owner, authentication, source, open Trip and mapping lifetime before and
after the injected RPC. Default startup refuses before authentication or RPC.
The current candidate uses future public RPC names corresponding to the private
protocol; the SQL wrappers, actual authenticated API path and execution grants
remain unqualified and uninstalled.

Recovery checks the original outcome before considering a retry. Dispatch
requires the original current session. A current successor session may inspect
or cancel its actor's unchanged original but cannot dispatch it. Unknown
cancellation is armed in IndexedDB before its request. A lost reply preserves
that intent and never authorizes replay of the original mutation.

A submitted proposal's withdrawal also preserves its exact prior outcome and
proposal identity inside a typed pending-cancellation witness. A pure check of
a still-pending proposal neither disarms withdrawal nor lets the planner treat
withdrawal as complete. Later inspection, rejection, approval and cancellation
must remain bound to the same proposal. A review superseded by another decision
is retained explicitly as superseded; the UI message does not claim that review
ran.

The shared queue lock coordinates cooperating tabs and recovery objects. Each
action rechecks its exact original and complete queue/metadata snapshot before
mutation dispatch. Terminal settlement uses an IndexedDB transaction to compare
and replace the observed queue/metadata, persist the original row plus SHA256
and validated proof, and remove only that queued row. A reply received after a
scope switch, abort, row change or disposal cannot settle the new view. Lost
replies, refusal and a failed subsequent planner refresh preserve originals or
their already committed decision proofs. There is no optimistic booking/cost
cache deletion.

Archive `committed` denotes a durable dispatch decision; its proof retains
whether the result is published, proposed, rejected or a superseded review.
Historical archive writers retain their prior grammar and bytes before v10 is
used. Once v10 exists, merges from other domains never downgrade it or drop its
lifecycle originals. The exact previous v9 interpreter treats v10 as opaque,
blocks replay and refuses rewriting it. Generic queue replay does not interpret
schema19. Unknown journals, changed hashes and cross-domain operation-ID reuse
are refused without removal.

## Qualification and remaining work

The local tests use fake IndexedDB, a modeled Web Locks implementation, the
real client repository/fences/Axios adapter, and an injected RPC model matching
the private SQL wire grammar. They exercise persisted originals and reopening
the database, lost dispatch/cancellation replies, successor sessions, scope and
queue changes, cold recovery before a planner snapshot, proposal resolution and
withdrawal, review supersession, coexistence with older domains and the frozen
v9 parser. Existing booking/review/read/conversion regressions run alongside.
This is not actual GoTrue, signed JWT, HTTP, a physical phone, real browser
multi-tab locking or cross-commit server concurrency acceptance.

The cold recovery inspector is composable only through the explicit
`bookingLifecycle` candidate option. Normal startup remains unchanged. B02f3
still requires the candidate v7 planner/store path, qualified SQL API wrappers,
native desktop/phone Trash/restore/review controls and truthful preservation of
linked costs/files. Storage byte availability and cleanup-worker races remain
an admission prerequisite. B02f4 retains actual Auth/API, distinct actors, real
browser coordination, lost replies/cold persistence, full product and rollout
qualification. The existing physical-delete cache path must remain bypassed.
TREK v5.2.2 stays deferred.
