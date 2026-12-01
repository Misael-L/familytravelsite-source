# B02c3d2b: observed stay changes and recovery

This batch completes the local backend stay-management protocol: full observed
edits, explicit existing-hotel link replacement/unlink, Trash and restore for
civil or numbered-day stays, whole-unit Family approval/withdrawal, original
command recovery and a coherent active/Trash reader. Website forms, retained
browser originals and native admission remain B02c3d3/B02c3e acceptance work.
Nothing in this local batch applies hosted migrations or activates production.

## Intent and independent facts

`family.stay-change.v1` binds an explicit Direct/Propose decision, original
actor/session, stay UUID and action. Save and restore carry a complete target,
a retain-or-set hotel link decision and an explicit arrival policy. Trash carries
only a keep-stop choice, so it cannot silently discard unrelated field edits.
Trip revision, the complete original companion-state digest and the selected
lodging/hotel digest are checked under the existing Trip recovery lock.

Stay dates and check-in guidance remain independent of hotel reservation facts.
Link replacement changes only the relationship; it never rewrites either hotel
reservation's dates, confirmation code, notes or catalog identity. A selected
booking must be a same-Trip hotel and cannot belong to another stay. Existing
hotel/lodging catalog matching constraints remain active.

An identical save performs no business DML and leaves revisions and timestamps
unchanged. The immutable operation decision still records that original as
committed with `changed:false`. Changed-input reuse of its operation UUID is a
conflict. Stale operations are retained for inspection/cancellation, never rebased.

## Arrival ownership

Moving a stay moves only its owned arrival, preserving the visit UUID, notes and
duration when possible. Check-in time is guidance, not an appointment timestamp.
An off-calendar stay move requires explicitly releasing an existing arrival.
`preserve` retains existing ownership without inventing a stop; `ensure` may
create a stop; `release` leaves the visit independent without deleting it.

An owned arrival shared by another active stay is released before its owner
moves or is trashed. Existing independent/shared visits at the target lodging/day
may be reused without taking ownership or editing them. New visits use an
explicit unused UUID. Native visit/context guards and final relational checks
remain active throughout the coordinated transaction.

Trash retains hotel facts and stay/visit identity. Restore can correct a retained
reversed numbered-day span and can select a replacement active lodging and hotel
link. A discarded/archived lodging source is never silently restored globally.
Trash access continues to require current Direct schedule authority. Family
Propose authority alone does not expose retained Trash rows.

## Narrow restoration permit

The old parent guard forbids editing a trashed stay. Link/span revision triggers
would otherwise prevent unlinking an incompatible hotel before restoring at a
new lodging. A hash-pinned patch allows only a revision/timestamp update while a
private, transaction-bound restoration permit matches the stay and current actor.
All business fields remain protected while the stay is still trashed.

A deferred constraint requires the permit to be removed and, for a restoration,
the stay to finish active with an advanced revision. Closing a permit while
leaving the stay trashed fails the entire transaction. This is not a client GUC,
a broad Trash-edit switch, or a relaxation of hotel/location/calendar constraints.
Both the permit table and helpers have no client/service-role grants.

## Family governance and recovery

A set/unlink hotel choice requires schedule and reservation authority as one
unit. Schedule-only changes require schedule authority. Direct intent cannot
fall back to a proposal, and proposal intent cannot publish after permissions
increase. Reviewers must have current Direct rights in all requested domains.
Approval rechecks mutable state and active author identity; stale proposals may
still be rejected or withdrawn without publishing children.

Immutable operation and resolution tables retain relational Trip, stay, Person
and Auth references, original command digests and exact receipts. Submitted
intents and final resolutions remain distinct from normalized business state.
The older creation protocol is unchanged. New read-only review-outcome endpoints
cover both creation and change reviews, including successor-session recovery;
execution remains fenced to the original reviewer session.

The management reader returns all bounded active stays, both submitted-proposal
queues and a paginated Trash view. Trash cursors retain the Trip revision and last
row, so a changed snapshot produces a conflict instead of skips or duplicated
rows. Trashed reversed spans remain visible for explicit correction. Oversized
aggregates fail rather than returning a partial success.

## Qualification and rollout

The nonce-owned local runner uses actual GoTrue password/TOTP and PostgREST, plus
synthetic business data only. It runs forced migration rollback, prior transport,
calendar and creation regressions, new lifecycle/governance cases, concurrent
operations, injected late failures, guarded copy/export and actual compiled
client validators. All owned RAM resources are cleaned in `finally`.

Copy continues to map published stay, day and owned-visit identities. Export adds
portable change proposals/resolutions using the existing exported-Trip scope,
secret-field omission and size limit. Original session-bearing envelopes are not
portable exports. Existing migrations, old receipts and retained private source
rows are not rewritten.

Next is B02c3d3: website stay forms, hotel-link choices, Trash and Family review UI,
retained browser originals and desktop/phone acceptance of the complete protocol.
The new backend APIs are not a default App or native admission flag.
