# Full App / native lodging qualification

Run from the repository root with the owned recovered local source:

```sh
python3 supabase/tests/planner_app_browser.py \
  --source-state /private/tmp/family-trek-521-delivery-20261126/s04-recovered-local-state-20261130.json \
  --fixture-dir /private/tmp/family-planner-app-browser-<unique-run>
```

The driver creates only nonce-owned RAM database/Auth/PostgREST services and
applies the existing fifteen pending migrations. The new app entry imports
the real `src/main`, which installs ordinary Family adapters and renders the
normal App, protected route and viewport-specific planner. The QA bridge signs
in through the actual SDK/TOTP and ordinary `authStore.loadUser`; its model
method only observes state. It never installs a substitute cohort, injects an
authenticated store, or replaces successful API responses.

Chrome at desktop and phone widths checks complete trip loading, native lodging
guidance, observed edit, cold normal App reload, confirmed Trash/restore,
selected-day creation and ordinary global logout. The labeled modal includes
its header Close button in the same accessible dialog. SQL verifies preserved
transport originals and independent file/expense companions. Earlier combined
reader permission/session/concurrency and migration rollback checks are reused.

External provider requests are aborted and recorded; this run qualifies App
integration and these lodging flows, not live maps or provider availability.
Service workers are blocked. Realtime delivery, older-client compatibility,
full offline preparation, official mobile shells and hosted acceptance remain
separate gates. The owned loopback candidate marker cannot enable a hosted or
default release profile.

`browser-proof.json` binds cases to source/application and compiled bytes. The
driver adds direct SQL evidence. Synthetic credentials and failure diagnostics
stay private; credential payloads are removed in `finally`. Cleanup removes
only owned fixture resources and releases RAM, preserving retained databases.
Do not edit runtime/fixture sources during an active run, or reset/prune Docker
to run it. Failed runs are diagnostics rather than release evidence.
