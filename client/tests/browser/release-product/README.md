# Local release product acceptance

`run.mjs` builds the ordinary production-mode App with the existing primary
writer profile, then uses desktop and phone browsers against real GoTrue,
PostgREST and PostgreSQL services in a disposable loopback fixture. No successful
Auth or Data API response is fabricated. The single injected failure loses the
HTTP acknowledgement **after** the actual New Trip transaction commits.

The operator prepares schema 193 from the 186 baseline migrations plus the seven
candidate migrations, using the pinned PostgreSQL 17.12 image, bounded RAM
volumes, disabled scheduler execution and a recorded local-only fixture identity.
Never point this test at an existing or hosted project.

Set `FAMILY_RELEASE_PRODUCT_FIXTURE` to an owner-only, nonsymlinked
`/private/tmp/family-release-product-<generation>/browser-fixture-private.json`.
The fixture contains `format: family-release-product-local-v1`, `schema: 193`,
its 32-character hexadecimal `nonce`, API `http://127.0.0.1:59721`, the **public**
`anon_key`, and `desktop`/`phone` synthetic owners under `actors`. Each owner has
`id`, `family_id`, `person_id`, `email` and `password`. Both start with active
patriarch memberships, linked people, confirmed email and no MFA factors. Seed
Mexico in the country catalog. Keep credentials out of the repository.

`logical_api` and `logical_site` must hash to the existing primary profile's
source and website commitments. Browser transport maps these two exact origins
to the fixed local API and the exact bytes of the generated website artifact. Other origins are aborted, redirects
are not followed by the transport mapper, and no hosted service is contacted.
This exercises the existing origin checks without changing product admission
rules. Only the public connection settings enter the generated bundle.

Run from the repository root with Node 24 and the existing installed dependencies:

```sh
node --max-old-space-size=8192 client/tests/browser/release-product/run.mjs
```

The runner uses local Google Chrome by default; an explicitly selected local
Chromium executable can be supplied in `PLAYWRIGHT_CHROMIUM_EXECUTABLE`. It writes
its build, source/input binding and sanitized result under the private fixture
directory. The build can be reused only while its application and connection
inputs match. For a changed application, preserve the old artifact and prepare a
fresh output generation. A failed run must be investigated, then its actors
retired and replaced before repeating enrollment; failures are not passes.

Assertions cover required MFA before trip access, invalid-code refusal, real TOTP
enrollment and owner linkage, New Trip helper/upload controls, currency selection,
receipt-backed retry after a lost committed response, dashboard reload, persisted
undated numbered days and currency, and denial after global sign-out. Retire the
synthetic accounts and remove only the recorded fixture resources afterward.
This is local product-flow evidence; it does not qualify hosted installation,
the final Cloudflare artifact, prior-client compatibility or the remaining Edge
and export flows.
