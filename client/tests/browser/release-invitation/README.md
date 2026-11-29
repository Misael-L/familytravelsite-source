# Local invitation and installed-worker acceptance

These runners use the production-mode App, actual GoTrue/PostgREST and the exact
previously built offline approval Edge artifact. Prepare a fresh disposable
schema193 fixture with the same guarded baseline/RAM/disabled-job workflow as
`../release-product/README.md`. Never use a retained or hosted project.

The fixture is an owner-only nonsymlink file at
`/private/tmp/family-release-product-<generation>/browser-fixture-private.json`.
It has the same public connection fields and nonce as the release-product runner.
Its `actors` are **newly invited child accounts**, already approved and linked to
unique roster people by the actual approval function. They have no password yet.
Provide `desktop`, `phone`, `cached_desktop` and `cached_phone`, each with `id`,
`family_id`, `person_id`, and a UUID email at `fixture.invalid`. The approval owner
must pass real MFA. The operator separately checks unauthorized approvals,
actual new-account creation, exact linkage and replay refusal before these flows.

Use the bounded, non-relaying RAM-only SMTP capture described in
`../release-auth/README.md`. `mail-private.json` stores its random control secret.
Actual GoTrue links are consumed once, with redirects disabled; their real303
Location is opened separately. No successful API response or user JWT is invented.
Retire failed-run actors and prepare fresh invitations before repeating a consumed
link. If replacement fixtures exhaust submission limits, use a fresh synthetic
Family; do not weaken a policy or change its clock.

Run with Node24, local Chrome and the existing dependencies:

```sh
FAMILY_RELEASE_PRODUCT_FIXTURE=/private/tmp/family-release-product-<generation>/browser-fixture-private.json \
node --max-old-space-size=8192 client/tests/browser/release-invitation/run.mjs
```

`run.mjs` builds if needed and checks forged-fragment refusal, root callback
routing, initial-password persistence, fresh password sign-in, exact identity,
reload, global sign-out and used-link refusal on desktop/phone. Workers are blocked
in this runner. Build fingerprints include application sources and root build
configuration, not unrelated browser-runner scripts; stage new App files first.

After that build, run the proxy guard and installed-worker checks sequentially:

```sh
FAMILY_RELEASE_PRODUCT_FIXTURE=/private/tmp/family-release-product-<generation>/browser-fixture-private.json \
node client/tests/browser/release-invitation/check-proxy.mjs

FAMILY_RELEASE_PRODUCT_FIXTURE=/private/tmp/family-release-product-<generation>/browser-fixture-private.json \
node --max-old-space-size=8192 client/tests/browser/release-invitation/worker.mjs
```

`site-proxy.mjs` accepts only the committed primary website/API names, maps both
TLS CONNECT authorities to a local listener, and forwards API requests only to
`127.0.0.1:59721`. It performs no remote DNS lookup or remote connection. Tests
cover foreign-target and offline refusal. A one-day local certificate is generated
with the installed Homebrew OpenSSL3; Chrome trusts only that generated public key
for this test process. No certificate is installed on the computer or phone.
The private key is removed on shutdown. API bodies and real user JWTs are passed
through; only embedded public transport credentials from the old build are
replaced with the local public key. The sink still has no external delivery.

`worker.mjs` installs the retained production artifact's actual generated worker,
seeds synthetic former-owner response caches, switches the same origin to the
new App, waits for real worker takeover, and checks current entry bytes and cache
retirement. It then accepts a fresh invitation, sets its first password, reloads,
signs out and opens the offline shell. Auth/API responses must never appear in
shared Cache Storage; public font/map entries remain. Both desktop and phone
viewports use real Chromium workers. No Playwright route interception is used, so
worker-owned network traffic is covered by the same local transport guard.
The retained artifact is an immutable local reference; do not rebuild or modify it.

This qualifies these local App/worker flows. It does not qualify the final
Cloudflare artifact, hosted Access/SMTP/gateway configuration, native WebViews,
every old-client mutation, or server-side cutover failures. Preserve sanitized
proof hashes, globally revoke and retire all synthetic users, remove only the
recorded fixture resources, and erase fixture credentials after acceptance.
