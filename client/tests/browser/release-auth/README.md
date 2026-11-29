# Local password-recovery acceptance

`run.mjs` builds the real App with the primary production writer profile, then
checks desktop and phone recovery against disposable schema193 GoTrue/PostgREST.
It uses the same guarded fixture and build binding as `release-product/run.mjs`.
For this runner, `actors.desktop` and `actors.phone` must instead be fresh,
confirmed synthetic **child** members with linked people and no MFA factors.
Each email must be a UUID at `fixture.invalid`. Never reuse these actors after a
successful password update, and never target a hosted or retained project.

The operator must prepare a RAM-only SMTP capture on the isolated fixture
network, reconfigure only that fixture's Auth container to use it, and preserve
all original Docker resources. The capture must have no relay or external client
implementation, reject non-fixture recipients, bound messages and mailbox size,
and expose its control API only at `http://127.0.0.1:59820/messages`. The owner-only,
nonsymlink `mail-private.json` next to the browser fixture contains the capture's
random `control` secret. The API requires `x-fixture-control` and responds with
`external_delivery_supported: false` and captured `messages` (`to`, `raw`). Keep
messages, callback tokens, credentials and local service keys outside the repo.

Use Node24, the existing dependencies and local Chromium:

```sh
FAMILY_RELEASE_PRODUCT_FIXTURE=/private/tmp/family-release-product-<generation>/browser-fixture-private.json \
node --max-old-space-size=8192 client/tests/browser/release-auth/run.mjs
```

The browser maps exact website bytes and API requests to the fixed local
fixture; unrelated origins are aborted. Email verification is a real GoTrue
request with redirects disabled. Its actual303 Location is then opened as a new,
intercepted browser navigation. This is deliberate: a browser redirect can skip
Playwright's document route interception. No successful API response or session
is fabricated. Service workers are blocked, so this does not qualify an installed
worker, a stale browser cache, hosted email delivery or the final release bundle.

The checks cover missing-session/legacy-token refusal, real mail dispatch,
one-use callback and SDK password update, confirmation mismatch, rejection of
the previous password, fresh-browser sign-in and exact Person linkage, reload,
used-link refusal, and enumeration-safe behavior for an unknown account.
`browser-auth-proof.json` contains only controlled labels, statuses and input
hashes. Screenshots stay private. Globally revoke and retire the synthetic users,
remove only the recorded fixture containers/volumes/network, and erase credential
files when done. New-invitation initial-password acceptance remains separate.
