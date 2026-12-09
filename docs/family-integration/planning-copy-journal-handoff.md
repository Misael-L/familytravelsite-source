# Planning-copy journals and cold-start recovery — B04e local checkpoint

The planning-copy workspace now retains its complete admitted original before a
send, records attempted sends/cancellations durably and recovers known outcomes
after reopening the source-owned database. This checkpoint uses existing local
schema293, with no new migration or hosted change. B04e remains in progress and
TREK v5.2.2 stays deferred.

## Durable behavior

Preparation obtains the actual admitted planning-copy context, including exact
money/FX and source counts, then stores the original row and its lossless digest
atomically with its preservation journal. The original account, Family, Person,
source URL, source Trip and sign-in are retained. No optimistic destination is
created. Opening the workspace or listing retained originals sends no copy or
outcome request automatically.

Before an initial save, a durable attempt marker commits locally. A lost response
keeps the original attempted, even when the server has already created its Trip.
Explicit inspection uses the new outcome protocol; it can find that saved receipt
without submitting another copy. Unknown inspection keeps the pending original
unchanged. An explicit retry retains the original operation and captured source;
it does not rebase, refresh the original or choose a replacement operation.
A successor sign-in may inspect, but cannot resubmit an older original.

Explicit cancellation first commits a distinct cancellation-pending marker. Lost
or rejected responses cannot rearm the copy or make local withdrawal safe.
Inspection can recover the authoritative cancellation receipt. A successor sign-in
can explicitly cancel an unseen original. A copy already committed stays committed.
Only a prepared, never-attempted original can be withdrawn locally, including
while offline in its existing workspace; this is distinct from server cancellation.
Opening the authenticated workspace still requires an online private session.

Terminal outcome preservation and removal of its live queue row form one database
transaction. A failed attempt-marker write prevents dispatch. A failed terminal
journal write leaves the attempted original available for inspection. Contradictory
terminal outcomes, changed queue rows, invalid proofs/digests and orphaned journal
entries refuse mutation and preserve the remaining evidence. Historical terminal
proofs are not rewritten merely because inspection uses a later sign-in.

The existing Web Lock coordinates separate workspaces/tabs, with exact-entry checks
after lock acquisition. Session/source/Family/Person/Trip/surface/lifetime fences
surround dispatch and completion. Missing locks refuse sending. Unrelated pending
work or unsettled source uploads blocks a new copy; inspection does not require
unrelated work to be cleared. The generic offline queue never replays these rows.
Native inspection is retained; native preparation, sending and cancellation remain
refused before dispatch.

## Storage compatibility and API integration

A new `trip_planning_copies` section uses preservation archive20. This is a deliberate
metadata version increment, not an IndexedDB schema upgrade. Physical IndexedDB18,
mutation queue2 and existing 8 MiB command/result limits stay unchanged. The shared
journal retains its existing 1,000-row/24 MiB aggregate bounds. Predecessor archive
formats retain their exact serialization while planning copies are absent. After
archive20 is written its version remains sticky, including after its new section
is emptied. The pinned archive19 reader refuses to update it and treats it as work
to preserve. No older command is reinterpreted as a planning copy.

The new transport allowlists exactly three existing authenticated wrappers:
admitted context, planning-copy save and version2 outcome with an explicit boolean
cancellation choice. It checks the current source, client and actual sign-in before
and after successful or failed I/O. Successor recovery never authorizes a changed
sign-in to submit an old request. It has no raw-table, older copy or automatic
fallback path. The preceding FX adapter and its clients remain unchanged.

The workspace is behind both existing local qualification and a separate
`VITE_FAMILY_PLANNING_COPY_QUALIFICATION=local-original-v1` requirement. Normal website
controls are not attached or enabled here, and SQL rollout/authorization remains
authoritative. A committed destination is exposed to a caller only after an
explicit current destination-header read and fresh Trip-list confirmation, under
the captured lifetime. A sign-in change during confirmation prevents publication.

## Verification and next work

The nonce-owned service rehearsal restores only existing schema/static metadata
and creates synthetic Family/Auth records. The actual frontend workspace runs over
GoTrue and PostgREST, using source-owned Dexie databases with fake-indexeddb and a
synthetic Web Lock implementation. It closes/reopens IndexedDB and replaces the
repository view registry between interrupted requests and recovery. The remote
Trip header is checked through actual RLS reads. The authenticated RPCs and database
commands are real; this is not a whole-App/browser or real multi-tab qualification.
The rehearsal confirms one destination after a lost save, two durable cancellations,
successor recovery and exact money beyond JavaScript's safe integer boundary.
Owned services and temporary database data are removed afterwards.

The actual local service flow and all six database/source postchecks passed.
All 2,021 backend tests in 48 files and 357 client tests in 11 files passed, including
18 new transport, 35 archive compatibility and 41 workspace tests. The service and
focused runs overlap these selections and are not additive. Both TypeScript checks,
74 source-preservation checks, carryover and formatting passed. Exact source hashes
and owned-service cleanup evidence are in the checkpoint receipt.

Next: attach and verify ordinary planning-copy/recovery controls, integrate inline
Persons/Days controls and derived estimates, then finish remaining Costs parity
and localization. Exact compiled whole-App desktop/phone cold recovery, real Web
Locks/competing tabs, interrupted publication, history/capacity qualification and
paired rollout remain. Planning-copy/planning gates remain disabled in production;
no source was published and production was not newly inspected in this checkpoint.
