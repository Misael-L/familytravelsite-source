# Booking lifecycle controls

B02f3e adds local candidate controls for booking Trash, same-ID restore,
Family lifecycle proposals, review and author withdrawal. The existing desktop
remove hook and phone reservation card open the same lifecycle confirmation.
They do not call physical reservation deletion or its cached-cost cleanup.
The planner also exposes a shared Booking Trash & review entry.

`bookingLifecycleControls: true` is an explicit cohort option. It requires the
complete `bookingLifecycle` candidate and its read/conversion prerequisites.
Normal bootstrap and published production profiles do not enable it. Server
dispatch and native-control admission are required by default. Only the owned
local test candidate uses `nativeBookingControls: false` to exercise the closed
protocol; this is not a production admission decision. No SQL, grants, API
admission flags or hosted configuration change in this unit.

The workspace displays active and retained bookings from the checked complete
Trip publication. Original expense amounts/currencies, file names and Person
travelers remain associated with their booking. Before any decision, it obtains
fresh server context and verifies the current source, Trip, account, Person,
private-database owner, sign-in and published layer. Direct versus Propose
authority and dependency blockers come from that context. A blocked approval
can still be rejected. File metadata and preserved counts do not prove Storage
byte availability; Storage and cleanup-worker qualification remain separate.

Every submitted decision is retained before dispatch. Its operation, publication
choice and review note are immutable. Repeated clicks share one attempt;
Check, Retry and Cancel use the exact original and existing durable outcome
engine. A lost reply does not authorize another operation. Confirmed results
refresh the complete Trip; failed refresh can be retried through outcome
inspection. Closing a dialog never cancels an operation. Cancellation and author
withdrawal each require a separate explicit confirmation.

Proposal descriptors are bound to the checked queue and cannot be edited into
another review. Review authority is rechecked before retaining a decision.
Author withdrawal is offered only when this device retains the exact original,
including a matching durable proposal receipt. Reconstructing an original from
a proposal descriptor, or fresh-device author withdrawal, is not implemented.
Cold recovery remains available for queued and journal-only originals.

Offline controls refuse new mutations and do not enqueue a new decision.
Source, actor, private-owner or cohort changes retire the open view. Disposal
and Trip reset close its sessions. The host stays mounted during its own checked
Trip refresh so a publication transition cannot lose the current confirmation.
Initial queue-read failures offer an explicit retry. Stale private details are
hidden when the owning session ends.

Qualification includes 888 tests across 26 files, with 26 new lifecycle-control
cases, plus 56 source-control checks. The real cohort, adapter, Trip store,
shared desktop removal hook, phone reservation-card path, review workspace and
retained original engine are exercised with injected SDK responses, fake
IndexedDB, modeled Web Locks and DOM viewport paths at 390 and 1440 pixels.
The v7 data shape derives from the existing sanitized SQL examples; transitions
and ancillary rows are modeled. These tests are not actual HTTP/GoTrue, browser
layout, physical-phone, native-shell or cross-commit acceptance.

Full client TypeScript and formatting pass. Thirteen targeted runtime/test files
pass lint without warnings. Two touched legacy files retain their six baseline
warnings with no new findings; embedded diagnostic line numbers and the existing
factory line count are normalized for that comparison. The evidence records the
exact file hashes and test selection.

Next are Storage byte/cleanup-worker checks and B02f4 actual Auth/API,
distinct-actor, real browser coordination, cross-commit, cold/lost-response,
exact-product and rollout acceptance. Client/server admission contracts must be
qualified together before execution is enabled. Production remains unchanged;
TREK v5.2.2 remains deferred.
