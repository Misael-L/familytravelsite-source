# B02c3e1: lossless shared transport fields

This records the bounded E1 field qualification. The subsequent native candidate
is documented in [native transport integration](transport-native-integration.md).

The current desktop dialog and phone sheet rebuild legacy transport metadata.
They cannot represent every field of the complete Family transport document.
This prerequisite supplies controlled shared fields and a lossless draft model
before either shell is connected to the newer save protocol. Existing native
forms, primary write admission and backend declarations remain unchanged.

## Draft and save boundaries

Opening a complete saved document validates its strict existing grammar before
cloning it. Unknown fields are refused rather than silently discarded. The draft
preserves root/child identities, route ordering, source observations, header and
per-leg codes, optional null/empty text, coordinates and independent event clocks.
Incomplete user input remains editable. The conversion back to a document checks
numeric grammar, paired coordinates, the existing document/schedule contracts and
exact observed Trip-day references. It never invents today's date or infers a
calendar date from a nearby numbered day.

Local times use text fields so whole and fractional seconds survive unchanged.
Date basis, named time zone and explicit UTC offset are independent choices.
Offsets display as signed hours/minutes with optional seconds; conversion keeps
the backend's exact integer seconds, including historical second offsets. The
existing backend remains responsible for physical named-zone/offset validation.
Changing a date basis never silently clears a separately entered clock or offset;
incomplete combinations are refused at the save boundary.

## Catalog identity and structural edits

The controls accept named, explicitly selected catalog observations. They retain
the current source until the user chooses another source or manual details.
Typing a name never fabricates a catalog identity or checksum. Changing away
from flight type retains a selected airline and requires an explicit manual
carrier choice before validation succeeds. Live search and observation capture
belong to the next integration step, not this field-only qualification.

An insertion, deletion or reorder previews every removed logical leg, including
its carrier/code details and both clocks. The user can keep the complete original
route or confirm replacement. Unchanged directed connections retain their IDs,
metadata and clocks; new connections get new identities and empty event facts.
The preview is bound to the entire opening draft. Applying it after any later
edit is refused, preventing confirmation from erasing newer work. The owning
form must disable Save while `routePending` is true; the controls freeze the
other fields until the route decision is resolved.

## Qualification and next step

Unit checks cover complete round-trips, all manual types and existing valid
clock vectors, independent text/geometry/source facts, null versus empty values,
observed-day refusal, route replacements and stable explicit labels. Actual
Chrome renders these same controlled fields at desktop and phone widths and
verifies edits, source detachment, route confirmation and no horizontal overflow.
Its inputs are synthetic display/grammar fixtures. There are no backend requests
or substituted successful backend responses. Source and compiled artifact hashes
bind that bounded qualification.

B02c3e remains in progress. B02c3e2 connects the fields to the existing desktop
dialog and phone sheet, complete reads/catalog observations, explicit legacy
conversion, observed save ports and retained recovery. It must qualify denial,
companions, lifetime changes, retry/reload and complete planner refresh before
normal App admission. Full B02d acceptance, including the known earlier-session
sole-reviewer lodging recovery case, still precedes hosted rollout. No database
migration, hosted setting, source publication or deployment occurs here.
