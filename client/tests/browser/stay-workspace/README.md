# Shared lodging workspace browser qualification

Run from the repository root with the guarded recovered local source state:

```sh
python3 supabase/tests/stay_workspace_browser.py \
  --source-state /private/tmp/family-trek-521-delivery-20261126/s04-recovered-local-state-20261130.json \
  --fixture-dir /private/tmp/family-stay-ui-browser-<unique-run>
```

The Python driver verifies source ownership, creates a nonce-owned RAM database,
applies the fourteen pending migrations locally and starts actual Auth/PostgREST.
The compiled shared product controls run in installed Google Chrome at desktop
and phone widths. Synthetic owner and child accounts perform actual password
and TOTP sign-ins. Successful API responses are never substituted.

The run covers undated creation, whole-second overnight guidance, independent
hotel facts/linking, complete planner refresh, Trash/restore identity, proposals,
approval/rejection, stale-form refusal, lost-save cold product recovery, export,
withdrawal confirmation and lost-withdrawal recovery after a fresh sign-in.
The review-recovery extension covers creation and change review attempts that
were never sent, new real sign-ins, explicit cancellation confirmation and local
dismissal, lost cancellation replies, retained originals, unchanged proposals
and fresh sole-reviewer decisions. Cancellation also preserves an already
completed decision whose reply was lost. Actual HTTP/SQL checks cover version1
compatibility, actor/Family/assurance denial, exact-original binding, concurrent
review/cancellation, private grants and immutable history. The new migration is
rehearsed with transaction rollback, preserving all four prior function bodies.
Only connection failures or real replies lost after completion are injected.
The save helper waits for the editor to close before checking the saved result;
a previous success message is not proof that a later operation completed.

`browser-proof.json` binds cases, source hashes, application inputs and compiled
artifacts. The driver adds direct SQL checks for independent hotel facts and
created stay identities. `cleanup-proof.json` verifies only owned resources were
removed, RAM released and retained source untouched. Credentials and failure
diagnostics stay private; the credential payload is removed in `finally`.

This fixture explicitly opts into `stayManagement`; default App admission,
native accommodation projection, service workers, official mobile clients and
hosted acceptance remain unqualified. Do not edit runtime/fixture inputs while a
qualification run is active. A failed run provides diagnostics, not release
evidence. Never reset or prune retained Docker resources to run this fixture.
