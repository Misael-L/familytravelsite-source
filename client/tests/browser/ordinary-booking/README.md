# Ordinary booking candidate acceptance

The runner compiles the actual desktop `ReservationModal`, phone `MReservationSheet`, shared Family review UI and opt-in complete planner cohort. All saves and decisions use the website's actual SDK, Axios handlers and versioned retained-command journals against disposable local Auth/TOTP/PostgREST services.

Run the owned orchestrator from the repository root with the existing verified local source-state receipt and a fresh `/private/tmp/family-ordinary-booking-browser-*` directory:

```
python3 supabase/tests/ordinary_booking_browser.py --source-state /private/tmp/<verified-local-state>.json --fixture-dir /private/tmp/family-ordinary-booking-browser-<run>
```

The orchestrator validates the source-state identity, creates only nonce-owned RAM resources, applies the pinned schema210 baseline and candidate211–217, seeds synthetic owners/proposers, and always removes its owned resources. It never accepts a hosted project URL. Synthetic credentials stay in a mode0600 private fixture and are deleted during cleanup. Browser requests are restricted to the two loopback service origins.

Acceptance covers complete native edits, undated Parking creation, independent address versus canonical place/stop identities, explicit Person replacement/clear, retained Trash references, proposals/approval/rejection/withdrawal, stale originals, real committed-response loss, cold recovery, cancellation after a new sign-in and mixed v1/v2 archive preservation. Older v1 entries originate from real server cancellation receipts rather than fabricated terminal proof.

This is an explicit local candidate, not normal App startup, a service-worker update, a frozen prior App build, the official mobile app or hosted production acceptance. Those admission, compatibility and rollout gates remain separate. The private proof distinguishes real Chrome checks from earlier component and SQL checks.
