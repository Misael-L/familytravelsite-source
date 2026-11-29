# Local Auth failure and recovery acceptance

`run.mjs` builds the real App with the primary production writer profile and uses
actual schema193 GoTrue/PostgREST and RAM-only SMTP capture. Use the guarded local
fixture described in `../release-auth/README.md`. This runner additionally needs
ten fresh confirmed synthetic child accounts, named `desktop_<case>` and
`phone_<case>` for `ack`, `outage`, `revoked`, `known` and `late`. Each has its own
linked Family/Person. Keep credentials outside the repository in the owner-only
fixture file; never use hosted or retained accounts.

Run with Node24, the existing dependencies and local Chromium:

```sh
FAMILY_RELEASE_PRODUCT_FIXTURE=/private/tmp/family-release-product-<generation>/browser-fixture-private.json \
node --max-old-space-size=8192 client/tests/browser/release-auth-failures/run.mjs
```

The production-mode build binds tracked source bytes and public fixture inputs.
Only the fixed logical website/API origins map to local files and loopback
services; other destinations are blocked. Workers are blocked. This runner does
not qualify the final Cloudflare bundle, hosted mail or installed-worker behavior.

Three explicit transport failures are injected once per desktop/phone scenario:
a committed password PUT loses its response, a PUT is aborted before forwarding,
and a committed response is delayed until the session is actually revoked.
Successful API responses, sessions and authorization decisions are never
fabricated. Revocation and known-rejection cases use actual GoTrue logout and
policy errors.
Known password rejection remains retryable; uncertain outcomes remove the form
and offer a fresh real mail link. The runner respects the fixture's real resend
limit. Fresh password sign-ins verify which changes actually persisted. A late
acknowledgement may truthfully report the committed password change while the
retired session remains refused by the Family bootstrap.

Fourteen checks cover desktop and phone. Proof contains controlled labels,
statuses and hashes; callback tokens, mail bodies, credentials and screenshots
remain private. Retire all synthetic users, revoke their sessions, remove only
the recorded disposable containers/RAM volumes/network, and erase credentials
when done. The ordinary eighteen recovery checks use separate reserved actors.
