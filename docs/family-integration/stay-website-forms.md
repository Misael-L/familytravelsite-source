# B02c3d3b: shared website lodging workspace

The subsequent review-attempt recovery fix is documented in
[stay review recovery](stay-review-recovery.md). The limits below describe this
earlier qualification and are retained as historical evidence.

This batch connects the schema207 stay protocol to shared desktop and phone
controls through `FamilyPlannerBoundary`. A qualified cohort exposes one lodging
workspace containing active stays, lodging Trash, Family proposals and retained
original operations. Normal App startup does not enable the new cohort option.
No migration, hosted setting, source publication or deployment is part of this
batch. The twelve previously qualified migrations remain pending.

## Forms and independent hotel facts

The editor supports civil dates and numbered Trip days, whole-second local
check-in/check-out guidance, explicit overnight windows, time zones and stay
notes. Undated days remain undated. A new hotel reservation has its own dates,
notes, title, confirmation code and URL; linking an existing hotel preserves
those facts. Hotel choices exclude reservations already owned by another active
stay. Arrival choices explicitly preserve, ensure or release the stay's own
itinerary arrival. Trash keeps the hotel reservation and preserves shared stops.
Restore keeps identities, and a reversed retained day span requires correction.

Direct publication and Family proposals are explicit choices. Permission refusal
occurs before retention and does not silently turn one choice into the other.
Review shows the complete proposed unit, including independent reservation facts
and arrival choices. Approval/rejection has a distinct outcome message; a
submitted proposal is never displayed as a published stay.

The shared field component uses explicit label/input IDs and separate helper
descriptions. A real-browser check exposed an implicit label that incorporated
prefilled textarea content into its accessible name; explicit labels fix that
editing and assistive-technology defect.

## Observation, publication and recovery

`createStayWorkspacePort` obtains current management, planner and booking reads
under one account, Family, Trip, source and published-layer lifetime. It requires
matching revisions and observed day identities. A stale opening form cannot
rebase itself onto a newer observation. An edit retains the complete selected
stay state, and review retains the selected proposal digest.

The editor prepares one command, retains it before sending and freezes all
fields once prepared. Retry sends that original command. Closing, switching
account/source/Trip or ending the Auth session retires the view without deleting
retained work. Trash withdrawal requires explicit confirmation.

An uncertain command can temporarily prevent fresh choice reads. The editor
keeps its opening snapshot, frozen values and original Retry available during
that state; it neither hides those fields nor substitutes newer choices.

Successful submission refreshes the complete guarded planner cohort and then
rereads management and choices. It does not optimistically inject a stay,
arrival or reservation into a native store. Reload invalidates the repository's
Trip cache before refreshing, so an external calendar change is observed.

Cold planner recovery recognizes this exact original-command namespace before
attempting a complete load. Check resolves a lost commit without resending it;
retry preserves original bytes. A durably armed withdrawal can complete after a
new real sign-in without sending the cancelled original. Generic replay remains
unable to dispatch this namespace. Export preserves unresolved originals.
Explicit settlement messages distinguish submitted/rejected proposals from
published lodging changes.

## Qualification scope and remaining acceptance

The browser fixture uses the actual shared controls, qualified cohort, product
recovery boundary, GoTrue password/TOTP, PostgREST, IndexedDB and Web Locks.
Successful service responses are real. Fault injection only prevents a send or
drops a real reply. Independent SQL checks verify unchanged hotel facts and
exact created identities. The driver binds source/compiled hashes and removes
only its nonce-owned RAM fixture and private credential payload.

This qualification does not enable default App startup, the older native
accommodation projection/forms, service workers, the official mobile client or
hosted acceptance. Native transport forms and complete B02d acceptance remain
next. The native stay projection, cross-session lifetime cases and complete
older-client/recovery acceptance must also be qualified before release admission.

One known protocol limit remains: an unknown review from an earlier Auth session
cannot execute in a successor session and reviews have no withdrawal operation.
Another Family decision may supersede it. The sole-reviewer case needs explicit
resolution in complete recovery acceptance; this batch does not claim it fixed.

Reproduction is in `client/tests/browser/stay-workspace/README.md`; durable
results belong in the B02c3d3b evidence file and delivery ledger.
