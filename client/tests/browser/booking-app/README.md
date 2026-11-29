# Ordinary App booking admission qualification

From the repository root, with the installed pinned dependencies, Docker,
Python and local Chrome available:

```sh
python3 supabase/tests/booking_creation_app.py \
  --source-state /private/tmp/family-trek-521-delivery-20261126/s04-local-state.json \
  --origin-config /private/tmp/<reviewed-private-origin-config>.json \
  --fixture-dir /private/tmp/family-booking-app-<fresh-generation>
```

The guarded parent copies only schema/static catalogs from the positively
marked, read-only schema187 source into a fresh RAM database. It starts owned
loopback GoTrue/PostgREST services and creates synthetic actors through real
password/TOTP Auth. It applies the existing protocol migrations to schema194,
creates a populated booking, then verifies the new capability migration's
forced rollback, preserved function/grants, unchanged graph and successful
schema195 upgrade. Anonymous/AAL1 denial and a reader's independent capability
versus action admission are checked against the real API.

The origin config is an owner-only, nonsymlinked JSON file under `/private/tmp`
with exactly `logical_api` and `logical_site`. Both must hash to the existing
primary profile commitments before any fixture starts. Keep connection values
out of published source; this config contains no account credentials.

The browser runner builds the ordinary `client/index.html` -> `main.tsx` -> App
entry with the existing Vite configuration, public-configuration receipt and
primary origin/profile guards. It installs no custom React root, planner port,
SDK replacement or fabricated user session. The actual login UI waits for real
MFA completion before navigation. Desktop and phone layouts use their native
booking forms, source-owned IndexedDB and normal Trip recovery screen.

Both exact configured origins are intercepted: website requests receive the
compiled artifact bytes and API requests go only to the owned loopback fixture.
The fixture's publishable key maps to its anonymous role token at this transport
gateway, as a local API-key lookup; actual GoTrue/TOTP user JWTs are forwarded
unchanged. API response bodies are never synthesized. Account credentials and
TOTP state remain in a mode0600 runtime fixture and never enter Vite inputs.

Checks cover native creation, blank dates, current coherent reread, stable
identity after cold reload, lost committed replies, explicit cancellation and
dismissal, durable cancellation recovery, sign-out preservation and successor
session refusal to execute an earlier original. Faulted saves wait for the
actual injected fault before closing the form. Other origins are denied;
recognized map/weather/rate provider refusals are recorded as unqualified
dependencies. WebSockets and service workers are blocked.

Success/failure removes only the recorded new Docker resources and service/
actor credential files. The source database and hosted services are unchanged.
Private logs, screenshots, build inputs, artifact manifests and proofs remain
under the fresh fixture directory. Never deploy its artifacts.

This qualifies local normal-App admission for the untimed header/civil-date
protocol. It does not qualify clocks, transport endpoints or linked companions,
physical Safari, the official native app, service-worker lifecycle, realtime,
hosted installation, exact Cloudflare/source publication, or rollback-client
compatibility in the default run. The retained-client mode below adds the
scoped rollback checks; the other release and feature gates remain separate.

For the retained production-client rehearsal, add `--prior-artifact` with the
private retained artifact directory. The runner independently verifies every
file against the recorded live tree (including the exact entry bundle), serves
those unmodified bytes at the same logical website origin and rechecks the tree
afterward. Only its verified public anonymous key is translated at the local
gateway; real user JWTs are preserved. The prior client and candidate share the
actual browser's source-owned database. No test writes queue or journal rows.

The rollback checks distinguish an already-open prior tab from a cold prior
client: source selection already pauses pending originals on cold startup.
They exercise the old tab's visibility/reconnect triggers, old cache-clear and
sign-out controls, then return to candidate retry/cancellation recovery. They
also preserve opaque terminal archives when the executable queue is empty.
The diagnostic `--rollback-probe` stops after the original schema2 warm-tab
metadata alteration is reproduced; it is a negative control, not acceptance.
It requires the historical pre-fix App inputs; a current format3 original
deliberately fails that control's schema2 precondition.
Service workers, hardware/native shells and hosted rollout remain unqualified.

To test an already frozen release, supply `--candidate-root`,
`--public-build-env` and `--asset-base http://127.0.0.1:5794` to the parent.
The candidate root contains the verified source build receipt and complete
asset manifest; the public environment file stays owner-only under
`/private/tmp`. Run its static Worker locally on that loopback address first.
This mode performs no Vite or workspace rebuild. It verifies the complete
artifact before and after the flow, its App input digest and approved public
configuration receipt, and serves the Worker responses including the actual
headers unchanged. Every returned asset body must match the frozen file.
Real password/TOTP and database calls still reach only the owned local fixture;
its gateway translates the reviewed public deployment key, preserving user
JWTs. These are exact-artifact local checks, not hosted acceptance.
