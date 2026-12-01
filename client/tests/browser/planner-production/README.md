# Complete planner production profile

This qualification builds the normal App with the explicit
`primary-complete-planner-production-v1` profile and a Family release descriptor.
It verifies the frozen 22-case worker candidate first; only the four listed
profile/configuration inputs may differ from that candidate. Other inherited
application and proxy sources remain byte exact.

The existing primary-origin proxy routes page and worker HTTPS requests only to
nonce-owned loopback services. Real GoTrue sign-in/MFA, PostgREST, IndexedDB,
Web Locks, native forms and generated Workbox workers are used. Private API
bodies, user JWTs and database outcomes are not fabricated or rewritten.

```sh
python3 supabase/tests/planner_production_browser.py \
  --source-state /private/tmp/family-trek-521-delivery-20261126/s04-recovered-local-state-20261130.json \
  --origin-config /private/tmp/<reviewed-origins>.json \
  --prior-root /private/tmp/family-booking-release-20261129-b40122d \
  --candidate-root /private/tmp/family-planner-worker-browser-20261130-h/candidate-dist \
  --fixture-dir /private/tmp/family-planner-worker-production-browser-<unique-run>
```

This covers production-profile admission, current-versus-prior worker updates,
failed precache, retained transport/stay recovery, rollback, offline shell boot
and signed-out startup on desktop and phone. The full artifact manifests and
original SQL companions are checked again after the browser run. The existing
read checks also cover live-session revocation and cross-Family access.

All temporary database services and TLS keys belong to this fixture. Nothing
is installed into the system trust store or changed in hosted services.
Production preflight, release-operator admission, full offline planner data,
unlisted routes/roles and Cloudflare activation remain separate gates.
