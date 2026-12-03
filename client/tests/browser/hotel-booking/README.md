# Hotel booking browser acceptance

This harness compiles the actual desktop ReservationModal, phone MReservationSheet, shared hotel fields and review details, planner boundary and complete schema225 cohort. It uses actual local password/TOTP authentication, the website SDK and Axios handlers, IndexedDB originals and Web Locks.

Run from the repository root with an existing verified local source-state receipt and a fresh private output directory:

```
python3 supabase/tests/hotel_booking_browser.py --source-state /private/tmp/<verified-local-state>.json --fixture-dir /private/tmp/family-hotel-booking-browser-<run>
```

The orchestrator creates only nonce-owned RAM services, applies the pinned schema210 baseline plus candidates211–225, and seeds synthetic Families, owners and proposers. It always removes its owned services and deletes the private browser credential payload. It accepts no hosted API URL. Chrome requests are restricted to the local website and owned API origins. Fault injection blocks actual dispatch or drops actual successful replies; it never invents a successful business response.

Coverage includes independent booking addresses/dates/Person allocations, manual lodging with unknown or exact pins, numbered and off-calendar stay spans, full overnight guidance, owned arrival release and reuse of an existing matching stop when ensuring arrival, stay unlink/relink, acknowledged shared-place changes and catalog override reset. Classified clears, retained Trash links, legacy metadata/timestamps, proposals with no published overlay, review/rejection/withdrawal, lost replies, failed refreshes, cold recovery, successor cancellation and stale observations remain explicit. Real v1–v4 cancellation proofs retain original bytes/hashes beside v5 work.

Application inputs are hashed before building and checked after acceptance. Screenshots support desktop/phone layout inspection. This is real headless Chrome at desktop and phone viewport/touch settings, not physical-device or official installed-app acceptance. Default App startup, previous service workers, full field/conversion policy, hosted acceptance and normal release admission remain separate gates.
