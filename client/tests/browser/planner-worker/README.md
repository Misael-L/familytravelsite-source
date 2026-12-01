# Actual primary-origin worker acceptance

The driver uses owned schema210 Auth/PostgREST services and the unmodified
current-production artifact. It verifies the reference candidate against the
prior 72-case compatibility/authority proof, then builds the current candidate
using the normal Vite entry and configuration. The only changed application
input is the planner read barrier's layer, below the release notice and normal
modal. All other reference application inputs must remain byte exact. No app,
worker, IndexedDB or private API response is fabricated. Full artifact manifests
are frozen before and after.

```sh
python3 supabase/tests/planner_worker_browser.py \
  --source-state /private/tmp/family-trek-521-delivery-20261126/s04-recovered-local-state-20261130.json \
  --origin-config /private/tmp/<reviewed-origins>.json \
  --prior-root /private/tmp/family-booking-release-20261129-b40122d \
  --candidate-root /private/tmp/family-planner-compatibility-browser-20261130-lifecycle-d/candidate-dist \
  --fixture-dir /private/tmp/family-planner-worker-browser-<unique-run>
```

`primaryProxy.mjs` accepts only the reviewed primary source/site hashes and
routes their HTTPS CONNECT tunnels to its own IPv4 loopback TLS listener.
Only the marked loopback API can receive forwarded API calls. Unknown HTTP,
CONNECT and WebSocket destinations are refused; no destination DNS is used.
Both page- and worker-owned network traffic pass through the browser proxy.
Only the public anonymous key is mapped to the fixture's anonymous key; real
user JWTs and all backend response bodies stay unchanged. Canonical SQL/API verification uses
the same token observed on a successful actual AAL2 private RPC, never a new
session or a page-response body that may have been served through a worker.
That read-only verifier connects directly to the marked loopback API through
Node HTTP; browser-associated request contexts intentionally remain proxied
and cannot use plain HTTP. The browser guard is never relaxed. The loopback gateway
preflight additionally permits the installed SDK's accept-profile/content-profile
headers; this changes no backend identity or permission check. The two static
artifact roots and their generated security headers are served unchanged.

An ephemeral test certificate lives only in the owner-private fixture directory.
The isolated headless browser accepts it with a process flag. Nothing is added
to the system trust store and no hosted TLS configuration changes. Cleanup
removes the key/certificate and closes only owned listeners/services. The
transport smoke check uses a stub solely to qualify proxy routing, then installs
the actual production worker; it does not claim Auth or database acceptance.

The full flow uses actual login/MFA, native forms, the release notice and
generated Workbox workers. It qualifies successful update, a real failed
precache, next-launch recovery, rollback with opaque transport/lodging work,
offline shell boot, once-only original recovery, shared-cache exclusions and
signed-out cold startup. A shell check requires the actual document entry,
activated controller and precached HTML to agree, with no installing/waiting
worker. Before using the global release notice, the actual editor is closed through its
normal Cancel/Close control and the retained original is compared unchanged.
No control is force-clicked and no queue/journal row is inserted by tests.
The current candidate is also cold-launched with pending recovery before using
the actual notice, exercising the corrected full-screen barrier layer. The
immutable older production artifact retains its notice-layer defect: upgrading
from its blocked stay-recovery screen uses a real cold reload, rather than an
inaccessible notice or patched old bytes. That limitation is recorded in proof.

The offline check qualifies shell availability and retained-work preservation;
it does not qualify the complete planner's offline data model. Hosted rollout,
physical/native clients, all unlisted flows and full migration rollback retain
their existing gates. All fifteen pending migrations remain immutable.
