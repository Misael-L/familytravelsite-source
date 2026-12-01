# Real local transport route qualification

Run from the repository root with the installed pinned Node24 dependencies,
Python, Docker and local Google Chrome:

```sh
python3 supabase/tests/transport_routes_http.py \
  --source-state /private/tmp/family-trek-521-delivery-20261126/s04-local-state.json \
  --fixture-dir /private/tmp/family-transport-http-<fresh-generation>

python3 supabase/tests/transport_routes_browser.py \
  --source-state /private/tmp/family-trek-521-delivery-20261126/s04-local-state.json \
  --fixture-dir /private/tmp/family-transport-browser-<fresh-generation>
```

Both runners use the guarded, loopback-only GoTrue/PostgREST fixture and a new
RAM-only PostgreSQL database. They restore only schema and static capabilities
from the positively marked local schema187 source, then apply the explicitly
bounded schema196 target. Existing schema194/195 runners exclude later
migrations. Only synthetic accounts, Families and routes are created. Cleanup
checks exact resource IDs/nonces and removes only those newly owned resources.
No hosted changes, existing business data or original credentials are used.

The17 HTTP cases use real password/TOTP sessions and PostgREST, with no successful
claim substitution. They qualify stable stop/leg identity, coherent reads,
numbered-day/header preservation, retry, cancellation, stale/changed originals,
permissions, sign-out, private journal isolation and unsupported companion refusal.

The28 browser checks compile the actual route coordinator, Axios handler, SDK,
canonical reader, journal and recovery UI with production-mode Vite. Chrome runs
at desktop and phone widths using real IndexedDB and Web Locks. The fixture uses
an explicit, minimal route editing harness; it does **not** mount the full desktop
TransportModal or phone transport sheet. Product recovery uses the actual
`FamilyPlannerTaskRecovery` and normal `createPlannerCommandRecovery` dispatcher.

Checks include real browser password/TOTP and bootstrap, same-form concurrent
submissions, cold page reload, lost commit/cancellation acknowledgements, generic
flush refusal, second cancellation confirmation, cleanup/export, two-tab
serialization, and successor-login check/cancel without execution authority.
Fault injection either blocks before send or discards the response after
`route.fetch()` receives the real backend result. No successful Auth/Data API
responses are fabricated. Requests outside the exact fixture origins are denied.

Proof files bind fixture sources, application inputs and compiled artifacts.
Screenshots cover recovery controls at both widths. Private account/configuration
payloads are removed after success or failure; private diagnostics and compiled
fixture artifacts stay outside the repository. Do not deploy these entrypoints.

This does not qualify the default App bootstrap, primary production admission,
an installed service worker, the official app, physical-phone Safari, complete
prior-client rollback, clocks/catalogs, transport creation, linked stays or full
transport forms. Those gates remain explicit before production rollout.
