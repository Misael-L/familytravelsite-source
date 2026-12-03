# Complete booking candidate browser qualification

Compiles the actual desktop `ReservationModal`, phone `MReservationSheet`, shared conversion/hotel/timing fields, shared proposal review and retained recovery under the schema230 candidate cohort. Uses the real browser Supabase SDK, local password/TOTP sign-in, PostgREST, IndexedDB and Web Locks. The default website bootstrap and normal writer/reviewer admission remain unchanged.

Run from the repository root:

```sh
python3 supabase/tests/booking_complete_browser.py \
  --source-state <verified local recovery receipt> \
  --fixture-dir /private/tmp/family-booking-complete-browser-<run>
```

The private orchestrator restores only nonce-owned RAM services from the verified local baseline, applies the twenty pinned candidate migrations (211–230), reproduces the converted-hotel timing compatibility defect and tests its migration failure/rollback/reapply, creates synthetic owner/proposer Families, freezes qualification sources and proves only the private hotel validator body changes (all other bodies and every ACL stay exact), then compares post-migration function bodies/ACLs and local advisory results. It always removes only its owned services and deletes the private browser credentials file. It accepts no hosted service URL. Chrome is restricted to the local compiled fixture and owned API. Network faults abort actual dispatch or discard actual successful responses; no successful business response is fabricated.

The retained hotel-browser scenarios run again through the v6 complete read: reservation addresses/dates and travelers; manual lodging, explicit coordinates and override resets; numbered/civil independent stays; second-precision overnight guidance; arrival creation/release/reuse; unlink/relink; Trash references; proposals, review, rejection and withdrawal; stale context; lost save/review/cancellation replies and cold/later-sign-in recovery. Earlier v1–v4 cancellations remain exact alongside v5 and v6 originals.

Additional actual form acceptance covers:

- Saved conversion context versus unsaved parent edits, including returning without losing the parent draft.
- Explicit legacy-venue classification and linked-stay detachment before any dispatch.
- Both conversion directions, every header field and explicit complete traveler selection.
- Retained legacy microseconds/metadata and replaced overnight clocks with fractional seconds, time zone and offsets.
- Atomic new lodging, independent booking address, numbered stay, full guidance and arrival companions, including explicit ordinary visit clearing.
- Full proposal details and approval/rejection/withdrawal without optimistic business overlays.
- Exact schema17/18 journals, lost responses, cold recovery, cancellation after later sign-in, stale observations and no generic background replay.
- Subsequent ordinary/hotel native editing preserving clocks and linked identities.
- File and expense actions rejecting the entire unit before partial header saving or legacy callbacks. These independent workflows remain unqualified; this suite does not enable them. The fixture explicitly exposes these controls with synthetic addon/upload capability so their guards are exercised.

Screenshots capture editor and review in both profiles. “Phone” means a touch-enabled mobile viewport in headless Chrome; physical devices and the official mobile app are separate qualification. Service-worker updates, default App startup, normal admission, hosted QA, publication and rollout remain separate gates.
