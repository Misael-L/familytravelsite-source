# Complete hotel booking read

B02e3c4c1 extends the locked complete planner read so the hotel writer's facts
can reach the website without being interpreted as ordinary bookings. It is a
read prerequisite for the shared hotel forms and original-operation recovery in
B02e3c4c2. Candidate schema225 is local only; normal startup admission is unchanged.

## One locked generation

`get_family_complete_planner_view_v5` wraps the existing v4 read under the same
live private-session, AAL, Family/Trip access and aggregate Trip lock. It changes
only the version and complete `booking_venues` registry. Header/calendar facts,
explicit Person allocations, ordinary timing and provenance, saved locations,
visits, stay/link identity, guidance and itinerary observations remain the exact
checked v4 facts. No business table, column, mutation, backfill or new ledger is
introduced. Older read functions and their ACLs remain unchanged.

Each booking has exactly one venue entry. For hotels, a null venue means no typed
row exists: legacy facts remain unclassified. A complete nullable pair is the
explicit booking-owned venue, including an empty pair that classifies a clear.
Nonhotel entries preserve the established ordinary/transport representation and
cannot use hotel null semantics. This avoids a redundant hotel-only registry.
The complete response retains the 16MiB bound and refuses overflow without
truncation. No second browser request combines newer hotel facts with an older
planner snapshot.

The nullable classification is necessary: an address-only reservation need not
have a saved place, stay or travel dates. Its address may differ from both the
Trip place's override and the global hotel catalog. An explicit clear cannot be
replaced by either address or by an unknown legacy metadata value.

## Checked client facts and native presentation

The v5 client checks all existing planner, booking, timing, allocation, active
stay and arrival rules. It additionally checks the complete venue identities,
same-Trip lodging reference, any nonnull catalog hotel identity and active linked
stay location. Missing, duplicate or foreign venue entries refuse publication.
Retained locations and stay identities remain explicit; retained contents are not
invented as active choices. An archived catalog source can remain a known retained
reference, without becoming an eligible new selection.

The native projection retains `family_hotel_booking`: classified venue, saved
location reference, linked stay identity/active state and Trip revision. Canonical
values are cloned. A classified venue supplies the displayed booking address and
its own native place alias. It never overwrites saved-place/catalog facts or raw
legacy metadata. An unclassified venue preserves the historical presentation
path, while the marker retains its unclassified state for a fresh observed form.
The shared desktop/phone form initializer respects a classified empty address,
preventing a saved-place fallback from silently refilling it.

Off-calendar civil stays keep their canonical link and complete guidance, but
receive no fabricated native day or accommodation identity. A trashed stay keeps
its inactive relation identity without appearing in the active accommodation
list. A checked trashed hotel place can survive whole-bundle reconciliation only
for its exact booking. It cannot authorize another booking, file, expense or
other missing place/stop reference. Older read generations do not gain that hotel
allowance.

## Explicit candidate and session boundary

`hotelBookingRead` is an explicit local composition option. It requires complete
planner, allocation, ordinary and timed-read prerequisites. Its absence preserves
the previous generation selection. Bootstrap, environment/profile admission and
normal hotel save/review paths are unchanged.

The established read lease checks the original source, actor, private database,
Trip layer, route lifetime, cancellation and online state around the API and
projection work. Retained original work still holds the Trip guard. A refused or
downgraded response fails once; there is no fallback to a weaker read generation
or stale offline packet. This step does not reinterpret the v5 response as an
older offline-cache grammar.

## Qualification and next step

Owned SQL/Auth/TOTP/PostgREST checks cover legacy/empty/address-only hotels,
manual lodging with stay/arrival, independent text, mixed ordinary microseconds,
retained and off-calendar relationships, proposals and approval, a racing hotel
transaction, copy/export, current authority/session refusals and read purity.
The migration failure rehearsal preserves the previous bodies, ACLs and business
state. Earlier ordinary/timing read tests remain regression cases. Client checks
consume synthetic actual API packets, validate corruptions before publication,
and exercise read-session fencing and exact retained-reference reconciliation.

Next is B02e3c4c2: shared hotel form state and fields, explicit companion choices,
v5 save/review dispatch and retained browser recovery. Existing booking journal
schemas and original hashes must remain exact. B02e3c4d then qualifies actual
browser/API flows; B02e3c5 still requires complete fields and explicit hotel/
ordinary conversion policy before normal writer admission. TREK v5.2.2 remains
deferred. This local step does not deploy Supabase or Cloudflare, publish source,
or reactivate hosted QA.
