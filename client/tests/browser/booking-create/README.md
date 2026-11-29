# Real local booking browser qualification

Run from the repository root with the pinned installed Node24 dependencies,
Python standard library, Docker and local Google Chrome:

```sh
python3 supabase/tests/booking_creation_browser.py \
  --source-state /private/tmp/family-trek-521-delivery-20261126/s04-local-state.json \
  --fixture-dir /private/tmp/family-booking-browser-<fresh-generation>
```

The Python runner reuses the guarded schema194 RAM-only GoTrue/PostgREST fixture
from `supabase/tests/booking_creation_http_fixture.py`. It creates two synthetic
Families and owners. Only schema/static catalogs are copied from the read-only
schema187 source. No hosted service, existing account, business row or original
credential is used. Success and failure remove only the recorded new resources
and service/actor credential files; prior Docker resources remain intact.

The browser runner compiles the actual desktop `ReservationModal`, phone
`MReservationSheet`, shared booking callback, observed creation/recovery code,
coherent booking reader, IndexedDB and Web Locks using production-mode Vite.
It imports the actual desktop and phone styles. The Supabase SDK performs real
password/TOTP verification and Family bootstrap against the owned local API.
Only the public connection settings enter the bundle. Actor passwords and TOTP
state stay in the owner-only fixture and are passed to browser execution at
runtime. Requests outside the exact fixture website/API origins are aborted.

The34 checks cover both layouts, current canonical booking IDs after reload,
retained originals after a real committed HTTP response is lost, generic-flush
refusal, lost cancellation replies, atomic journal settlement, cache cleanup and
export, two-tab retry/cancellation serialization, sign-out preservation, and a
successor session's check/cancel authority without execution of an earlier
session's original. Network fault injection either blocks before send or drops
the reply after `route.fetch()` receives the real backend result. It never
supplies a successful synthetic Auth/Data API response.

The additional product-control checks mount the actual `FamilyPlannerTaskRecovery`
and normal `createPlannerCommandRecovery` dispatcher. They cover read-only
discovery/Check, a second cancellation confirmation and harmless dismissal,
lost commit/cancellation replies, cold recovery of the same pending cancellation,
and a guarded current booking reread after terminal settlement. The fixture
opener and canonical-read callback are test composition; the recovery buttons
and cancellation dialog are product code. Captures include both layouts' forms
and cancellation controls.

`browser-proof.json` binds fixture sources, application inputs and compiled
artifact hashes. Screenshots wait for the form opening animation to finish.
Private build/log captures stay in the fixture directory; do not publish these
test entrypoints or artifacts.

This is explicit local-cohort verification. The fixture composes the real forms
and coordinator directly. It exercises both test-only coordinator controls and
the real product recovery controls through the normal dispatcher.
It does not execute the default App bootstrap, production origin/request/RPC
admission, an installed service worker, Safari
on a physical phone, the official native app or the final Cloudflare artifact.
Production creation remains disabled until the separate admission stage passes.
