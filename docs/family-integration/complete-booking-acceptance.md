# Complete native booking acceptance (C5e)

This local candidate combines the previously qualified ordinary, timed, hotel/location and conversion protocols in the actual desktop and phone booking entrypoints. Its complete planner and proposal workspace use the explicit v6 read generation. Existing save/review protocols remain exact: ordinary and hotel edits keep their original versions, while type conversions and conversion reviews use v6. Merely reading a newer coherent view does not upgrade a retained command.

The new retained browser fixture is `client/tests/browser/booking-complete/`. The separately private orchestrator is `supabase/tests/booking_complete_browser.py`. The preceding C5d3 review evidence and C5a–C5d contract/session/API evidence remain applicable; this acceptance supplements them with compiled real browser forms and real local services.

## Supported coordinated effects

Booking headers include title, status, confirmation code, website and notes. Traveler replacement is a complete explicit Person selection, independent of Auth user IDs. Ordinary saved-place/address/visit controls and hotel reservation dates/venue controls keep their own domain contracts. Explicit timing controls distinguish numbered days, civil dates, local clocks and confirmed instants; independent stay guidance never silently supplies reservation dates or clocks.

Hotel companions include retaining/linking/unlinking a stay, creating or revising its independent dates/guidance, and explicit arrival-stop creation/release/preservation. Saved-place creation/updates and overrides have their own combined authority and observation checks; booking-specific address text remains separate. Hotel/ordinary conversion requires a reason, explicit legacy venue classification, an explicit decision on linked stays/ordinary visits and an explicit retain/replace timing policy. Original metadata and precise clocks remain preserved unless their qualified controls explicitly replace them.

The form also mirrors the database requirement to confirm a venue explicitly when a legacy `hotel_id`/`place_id` remains, even beside an already-normalized venue. The shared predicate drives the guidance and preflight; both native shells refuse before retaining or dispatching an invalid conversion. Four regression cases cover both legacy reference fields and both native shells.

Both native entrypoints use the same conversion form and proposal/review workspace. A conversion starts from saved details and returning preserves the parent's unsaved draft. A proposal has no optimistic business overlay. Approval/rejection acts on the whole immutable submitted unit, with current authority and source observations checked by the database.

## Converted hotel timing compatibility correction

Full browser acceptance found that a hotel produced by converting a classified timed event could be reviewed and saved, but a subsequent title-only hotel edit failed. The schema229 hotel validator predated shared nontransport timing and rejected any classified timing row as an attempted relabel.

Migration `20261201215030_family_converted_hotel_timing_compatibility.sql` permits an already-observed hotel update to retain its validated timing aggregate. It does not permit hotel commands to replace classified reservation dates, relabel an ordinary booking, change clocks or bypass combined stay/place authority. Existing context, roster, session, observation, typed command, timing integrity and proposal/review checks stay in effect. It changes one private invoker validator body, adds no API/version/grants/tables and rewrites no business rows. The explicit reverse patch restores the original body without removing timing or conversion data.

Owned tests reproduce the old refusal and check migration failure rollback, exact body/ACL boundaries, explicit rollback/reapply, the same retained header original, v5 proposal review, calendar refusal, unchanged timing guards and stale observations. Browser acceptance then checks subsequent native hotel editing after conversion.

## Unsupported independent effects

Files, costs and import effects are deliberately outside this candidate. A file or cost request must refuse the whole unit before saving an edited header or dispatching a legacy callback. Strict conversion and ordinary/hotel schemas reject unknown effects. Qualification exposes upload and budget controls explicitly in its synthetic UI so their guards can be checked. These tests do not complete or admit those independent features.

## Recovery and boundaries

Actual local response loss and blocked dispatch test retained originals, cold page recovery, later sign-ins, cancellation and proposal withdrawal. Generic background queue flush must not replay an original. Changed observations preserve the exact failed original rather than rebasing it. Historical original bytes/hashes/terminal proofs remain exact beside newer versions.

All backend services are nonce-owned, local, RAM-backed and removed on completion. The source database and hosted resources remain unchanged. The browser never receives a hosted service URL. The compatibility migration changes one private hotel validator body; every other function body and every ACL stays exact. Post-migration function bodies/ACLs and local advisory baselines are compared before/after browser acceptance. Qualification source and application build inputs are hashed; successful business responses are never mocked.

Desktop and touch-enabled phone viewport checks run in headless Chrome. They do not qualify physical devices, the official mobile app, service-worker updates, default App startup or hosted production. B02e4 still owns compatibility, normal writer/reviewer admission and controlled rollout. Production is last qualified at schema210; candidate211–230 remains local, with twenty pending migrations. TREK v5.2.2 stays deferred.
