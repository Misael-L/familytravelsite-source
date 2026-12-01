# Combined planner read browser qualification

Run from the repository root using the guarded recovered local source:

```sh
python3 supabase/tests/complete_planner_browser.py \
  --source-state /private/tmp/family-trek-521-delivery-20261126/s04-recovered-local-state-20261130.json \
  --fixture-dir /private/tmp/family-complete-planner-browser-<unique-run>
```

The driver creates a nonce-owned RAM database, applies fifteen pending feature
migrations, rehearses the new read migration's transaction rollback and starts
real Auth/PostgREST. It checks anonymous, assurance, Family and live-session
denials, owner/child reads, function privileges and serialization against an
actual concurrent Trip writer. No claim injection or successful response
substitution is used.

Installed Chrome runs actual desktop and phone transport editors and the shared
lodging workspace through ordinary `installFamilyPlanner`. Only the marked
owned loopback build can enable this combined candidate. It retains full
numbered-day/overnight lodging guidance, independent hotel dates, explicitly
unplaced civil stays, transport clocks, conversion originals and copy lineage.
Transport save/conversion, catalogs, lost replies, cold recovery, cancellation,
two-tab serialization, stale forms, sign-out and child authority are exercised.

This entrypoint does not import `src/main` or render the complete normal App.
Native lodging card/edit routing, older-client compatibility, service workers,
offline complete-trip caching, official mobile and hosted acceptance remain
separate qualification work. New complete packets never enter the older V4
complete-trip cache.

`browser-proof.json` binds cases, application/fixture hashes and compiled bytes;
the driver adds SQL preservation and permission/concurrency checks. Credentials
and failure diagnostics remain private. `finally` removes the credential
payload and only nonce-owned fixture resources, releasing RAM and leaving
retained databases untouched. Never edit runtime or fixture inputs during a run,
or prune/reset Docker to obtain capacity. Failed runs are diagnostics, not
release evidence.
