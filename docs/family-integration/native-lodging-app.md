# Full App and native lodging surfaces — B02d2b

Native desktop day controls and phone accommodation entrypoints open the shared
observed lodging editor for the qualified combined-reader candidate. They do
not flatten overnight guidance into the legacy minute-only form or call its
raw writes. Non-candidate native implementations keep their existing route.
Once a mounted phone entry belongs to the Family candidate, losing the owner
produces an ended-session message rather than falling back to legacy writers.

Each workspace port has one navigation binding in a WeakMap. It admits one
dialog at a time and is cleared on port reset or view unmount. A native launch
captures the current publication, private session, Trip, layer and read port.
The dialog checks the captured selection against freshly read lodging facts
before opening its editor. Changed or removed targets and changed creation
days/revisions require a fresh opening; another launch cannot replace a dirty
form. The editor still obtains its own server-observed context and authority.

Creation inherits the selected canonical numbered day and the next available
day without manufacturing dates. The shared editor handles save, proposals,
Trash and restoration with its retained original-command protocol. Desktop
Remove opens the explicit Trash confirmation instead of immediately deleting a
stay. The shared workspace keeps off-calendar stays and Trash discoverable.

Day cards display exact saved clocks, overnight day offset and time zone.
Phone timeline chips retain seconds for complete Family stays. The complete
booking projection supplies a native accommodation association only for an
active placed stay, while retaining its canonical active/retained link. This
keeps independent hotel dates unchanged and makes the hotel strip reachable
from the correct native lodging card.

The shared Modal accepts an optional dialog label for the whole panel. The
lodging workspace uses it so header, Close control and body belong to the same
accessible modal. The former body-only modal role excluded its own Close
control from the accessibility tree when used with the native day dialog.
Other Modal consumers retain their existing behavior.

The real App qualification entry imports `src/main`, signs in with actual
local Auth/TOTP and validates normal protected-route loading and desktop/phone
lodging flows. It does not inject a controller, response or authenticated
store. Reproduction, external-provider restrictions and remaining lifecycle
gates are recorded in `client/tests/browser/planner-app/README.md`. Existing
immutable migrations and hosted settings are unchanged by this implementation.
