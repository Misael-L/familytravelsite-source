# Complete transport protocol and product recovery browser qualification

This test-only composition runs the actual complete-document controller, Axios
adapter, SDK, observed port, coherent reader, journals and shared product recovery
controls. It never enables the native transport forms or the default App entry.

The Python driver starts only new owned RAM services from the pinned local source
schema/static catalog, applies the pending transport migrations through the complete
read, creates fresh synthetic desktop/phone Families and real GoTrue/TOTP actors,
and seeds complete normalized flight documents. It cleans only its resources and
private credential payload. No hosted account or production data is used.

```sh
python3 supabase/tests/transport_documents_browser.py \
  --source-state /private/tmp/family-trek-521-delivery-20261126/s04-local-state.json \
  --fixture-dir /private/tmp/family-transport-browser-document-<fresh-generation>
```

The Node runner builds a private Vite entry and uses installed Chrome at 1440×1000
and 390×844. It allows only the owned loopback API and preview origins. Successful
Auth/Data API responses are real. Failure injection either aborts a save before
send or discards an actual successful commit/cancellation response. The screenshot
captures the intentional failure/cancellation confirmation state.

Checks cover complete clock/catalog/reference facts, stable child identities,
cold reload, joined submissions, original retention, generic replay refusal,
product Check and confirmed cancellation, lost replies, export/cleanup, two real
tabs with Web Locks, and real global sign-out followed by a successor sign-in.
Input, compiled artifact and backend source hashes bind the proof. Unhandled page
errors and unexpected origins fail the run.

The resulting proof does not establish complete native form behavior, default App
bootstrap, service workers, physical phone/native-app acceptance, legacy conversion
or complete older-App rollback. The entrypoint and fixture must never be deployed.
