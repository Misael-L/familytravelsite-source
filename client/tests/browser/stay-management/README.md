# Local stay website protocol qualification

Run with a fresh private fixture directory:

```sh
python3 supabase/tests/stay_management_browser.py \
  --source-state /private/tmp/family-trek-521-delivery-20261126/s04-recovered-local-state-20261130.json \
  --fixture-dir /private/tmp/family-stay-browser-management-<fresh-generation>
```

The driver clones schema and reference data into a new nonce-owned RAM fixture,
applies the twelve pending migrations there, and creates synthetic Families and
real Auth/TOTP actors. Successful Auth/database responses are not substituted.
Chrome runs the compiled website adapter and form/recovery port with real
IndexedDB and Web Locks at desktop and phone widths.

Checks cover undated creation, independent hotel dates/notes, observed edits and
unlink, Trash/restore, whole-unit Family proposals and reviews, cold reload,
joined submissions, generic replay refusal, lost commit and cancellation
responses, successor sign-in restrictions and cleanup/export preservation.
SQL verifies created identity uniqueness and unchanged independent hotel facts.
The proof binds source and compiled artifacts. Owned resources and the synthetic
credential payload are removed in `finally`.

This harness does not qualify production stay forms, default App/native
admission, service workers, official mobile clients or a hosted rollout. Never
deploy this entrypoint. The next stage integrates the shared website controls
with the qualified port and the complete planner refresh/recovery flow.
