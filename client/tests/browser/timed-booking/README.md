# Timed booking candidate browser acceptance

This harness compiles the actual desktop `ReservationModal`, phone `MReservationSheet`, shared timing and Family review controls, planner boundary and complete schema221 cohort. Requests use the website's real SDK, Axios handlers, IndexedDB journals and Web Locks against disposable local Auth/TOTP/PostgREST services.

Run the owned orchestrator from the repository root with the existing verified local source-state receipt and a fresh private output directory:

```
python3 supabase/tests/timed_booking_browser.py --source-state /private/tmp/<verified-local-state>.json --fixture-dir /private/tmp/family-timed-booking-browser-<run>
```

The orchestrator guards the source-state identity, creates only nonce-owned RAM services, applies the pinned schema210 baseline and candidate211–221, and seeds synthetic owners/proposers. It always removes its own resources and deletes the private browser credential payload. It accepts no hosted service URL. Chrome requests are restricted to the local website and owned API origins; transport faults block requests before dispatch or drop actual successful replies.

The browser cases cover exact local microseconds, undated numbered days, later calendar assignment without implicit confirmation, explicit DST-fold offsets, overnight/end-only/cleared timing, legacy preservation and explicit replacement, invalid named-zone clocks, ordinary field/Person changes, retained Trash references, proposals/approval/rejection/withdrawal, interrupted saves and cancellation, reload recovery, and exact v1/v2/v3 original preservation. Earlier original proofs come from actual server cancellation receipts. The original legacy header is also checked in owned SQL after the browser run. Application inputs are hashed before building and rechecked after acceptance.

This is an explicit local candidate with the actual shared product controls. Normal App bootstrap, prior App/service-worker compatibility, official mobile, hosted acceptance and production admission remain separate gates. Desktop and phone refer to real headless Chrome at desktop and phone viewport/touch settings; they do not claim physical-device or installed-app acceptance.
