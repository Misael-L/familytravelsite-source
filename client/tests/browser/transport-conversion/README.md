# Explicit legacy-conversion and retained recovery browser qualification

This local-only entry exercises the qualified conversion controller, Axios
adapter, Supabase SDK, complete V3 reader, shared journals and product recovery
controls. It is not a native transport form or the default App.

Run the driver with a fresh private fixture directory:

```sh
python3 supabase/tests/transport_conversions_browser.py \
  --source-state /private/tmp/family-trek-521-delivery-20261126/s04-local-state.json \
  --fixture-dir /private/tmp/family-transport-browser-conversion-<fresh-generation>
```

The driver applies the nine pending transport migrations only to a new owned
RAM fixture, creates two synthetic Families with real Auth/TOTP actors, and seeds
six independent legacy cases per Family. Tests use Chrome at desktop and phone
widths. Successful Auth/database responses are real; only lost replies and
pre-send connection failures are injected.

Checks cover exact originals and explicit clock interpretations, stable IDs,
cold reload, joined submissions, generic replay refusal, product Check and
confirmed cancellation, lost cancellation replies, cleanup/export, two-tab locks,
and global sign-out with successor-session restrictions. SQL then verifies all
original snapshots. Source and compiled artifact hashes bind the proof. The
fixture removes only its owned resources and private credential payload.

Never deploy this entrypoint. Native forms, service workers, complete older-App
rollback, official mobile clients and hosted rollout remain separate qualifications.
