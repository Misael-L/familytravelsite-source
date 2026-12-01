# Actual App planner interactions — B02d3a

Run from the repository root with the owned recovered local source:

```sh
python3 supabase/tests/planner_interactions_browser.py \
  --source-state /private/tmp/family-trek-521-delivery-20261126/s04-recovered-local-state-20261130.json \
  --fixture-dir /private/tmp/family-planner-interactions-browser-<unique-run>
```

The driver derives a nonce-owned RAM database from the existing local schema
source, applies the same fifteen pending migrations, and starts real local
Auth/PostgREST. Each viewport has its own synthetic Family and actual Auth/TOTP
session. The browser entry imports normal `src/main`; the bridge only signs in
through the SDK and ordinary auth load, signs out, and observes state.

Desktop and phone flows open an existing transport through its native card and
detail panel, edit its notes while preserving its complete document, and create
a transport whose departure belongs to an undated numbered day. They assign
trip dates through the normal calendar control and check unchanged day/stay
identities, independently dated hotel facts, resolved relative transport dates,
full fractional clocks and absent UTC offsets. The final save deliberately
loses a genuine committed HTTP response. A cold App reload then checks the
retained original outcome and refreshes the complete planner without another
save request. The runner waits for the editor to close, rather than treating a
button's temporary Saving label as completion.

The driver also reuses the complete-reader scope, session, grants, concurrency
and transactional rollback checks. Direct SQL checks preserved legacy originals,
independent file/cost links and exactly one created booking per viewport.

The native desktop and phone hosts keep an already-open transport editor
mounted while its save refreshes the planner publication. Gating that mounted
editor on the temporary permission snapshot discarded its original session and
reopened a fresh form after the committed save. Launch permissions, original
session fences and backend authorization continue to govern each operation.

All nonlocal provider requests are aborted and recorded. Service workers are
blocked. Frozen older-client, service-worker lifecycle, complete offline data,
realtime delivery, official mobile, and hosted acceptance remain separate gates.
The strict loopback qualification marker does not admit a hosted/default build.
The probe does not grant new writer permissions or alter product source.

`browser-proof.json` binds cases to application, harness, backend and compiled
bytes. Failed runs are diagnostics only. Keep synthetic credentials and detailed
failure snapshots private. Cleanup removes only owned services, releases RAM and
unlinks credential payloads; it leaves retained source databases intact. Do not
edit runtime/fixture inputs while a run is active or prune/reset Docker to run it.
