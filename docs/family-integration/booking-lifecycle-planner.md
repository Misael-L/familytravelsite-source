# Booking lifecycle: complete planner publication

B02f3d connects the locally qualified v7 reader and lifecycle APIs to the explicit
Family planner candidate. `bookingLifecycle: true` requires the complete
conversion candidate, including its ordinary/timed/hotel, allocation and review
prerequisites. Normal startup and published production profiles do not opt in.
No SQL, default API execution privilege or backend admission changes here.

One complete v7 response supplies both booking sets. The bundle validates the
whole source and existing calendar, reconciles the complete booking resources,
and applies the canonical Person roster to active and retained travelers before
partitioning. Expenses and files remain full Trip resources: their original
booking links stay intact. The retained set never enters the active planner
pool, accommodation binding or ordinary reservation list. The existing v6 hotel
reference classification now recognizes v6 as well as v5, matching the hotel
projection it already serves.

A guarded complete Trip publication sets the active reservations and
`familyBookingLifecycle` together with the planner, expenses, files and other
required resources. The lifecycle field retains the checked source view and
retained native bookings. There is no call to physical reservation deletion or
its cached-cost cleanup. The snapshot stays in memory; this change does not
create a Dexie schema, write a generic offline cache or claim private offline
lifecycle support. Existing response bounds remain enforced.

Trip reset clears lifecycle data. A complete load without the lifecycle option
publishes null lifecycle data and retains its original reader generation.
Changes to local lifecycle data retire the corresponding planner publication.
A late source, actor, layer, private-database owner or disposed-cohort response
cannot replace the original Trip, and required-resource failures leave the
previously displayed records intact.

Cold load now composes the existing lifecycle original inspector into the
planner recovery surface. The read guard checks the shared original journal as
well as queued rows. Pending cancellation/review work for this Trip still blocks
a read after its queue row is gone; malformed journals refuse reads. An
unrelated Trip's retained work remains untouched and does not block this Trip.
A pending original arriving during a read prevents final store publication.
Inspection preserves originals and does not dispatch or cancel them implicitly.
The cold in-process flow also exercises explicit cancellation through the checked
cohort API, durable receipt retention and the subsequent current-Trip reload. A
cancelled attempt does not restore a booking trashed by another operation.
The explicit cohort routes lifecycle APIs through the checked handler; a cohort
without qualification refuses those routes before SQL.

Qualification uses the real cohort, adapter, Trip store, read guards and existing
DOM flows with fake IndexedDB, modeled Web Locks, injected RPC responses and
ancillary resources. The v7 shape comes from the previously sanitized SQL
examples; simulated state transitions do not constitute new database execution.
The evidence records the exact test selection and remaining limits.

New desktop/phone Trash, restore and lifecycle-review controls, Storage-byte and
cleanup-worker qualification, and B02f4 real Auth/API, distinct actors, browser
coordination, cross-commit, lost-response/cold-product and controlled rollout
acceptance remain open. Neither the database functions nor native lifecycle
controls are admitted. Production is unchanged and TREK v5.2.2 stays deferred.
