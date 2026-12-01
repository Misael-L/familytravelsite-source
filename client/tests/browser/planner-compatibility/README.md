# Complete planner / frozen production compatibility candidate

Run the private driver with the owned recovered source, owner-only origin
configuration, and retained production release root:

```sh
python3 supabase/tests/planner_compatibility_browser.py \
  --source-state /private/tmp/family-trek-521-delivery-20261126/s04-recovered-local-state-20261130.json \
  --origin-config /private/tmp/<reviewed-origins>.json \
  --prior-root /private/tmp/family-booking-release-20261129-b40122d \
  --fixture-dir /private/tmp/family-planner-compatibility-browser-<unique-run>
```

The exact deployed source b40122d, complete 3,798-file manifest and entry bundle
are pinned independently of mutable artifact metadata. Bytes are verified
before and after the flow; the old artifact is neither rebuilt nor rewritten.
The new ordinary index/main/App build opts into the separately bound
primary-complete-planner-candidate-v1 profile. Existing production, preview,
fallback and loopback profiles keep their existing admission. The candidate
requires the reviewed source/site pair, rejects qualification-marker mixing,
and admits only the complete observed transport/lodging routes and RPCs.
It does not grant backend authority or raw table access.

Actual password/MFA UI and normal planner forms create retained transport and
lodging originals. Candidate and frozen clients are served at the same logical
website origin and connect to the same logical source, so their IndexedDB is
actually shared. Every source request is intercepted and forwarded solely to
nonce-owned local Auth/PostgREST. The gateway maps only the public anonymous key;
actual user JWTs and API response bodies are unchanged. The fixture's anonymous
JWT and actor credentials never enter the build. Other network destinations
are blocked. No test inserts or rewrites queue/journal records.

The probe distinguishes warm prior tabs, cold startup/reconnect, candidate
retry and archive-only old-client reads. Each retained original and journal is
compared in full; successful recovery must save exactly once. Direct SQL
checks canonical outcomes, preserved legacy originals and independent file/cost
links. Source/application/compiled bytes and the public configuration receipt
are bound in the proof. All fifteen pending migrations are immutable.

The extended probe also covers actual old-client cache clearing, lost committed
cancellation replies, opaque pending/terminal journals through sign-out, a fresh
MFA session refusing earlier-session execution, and explicit actor-owned
cancellation. Both transport and lodging use real product-created originals.
Primary-profile acceptance covers travelling-child direct refusal/proposal,
author approval refusal, owner approval, stale concurrent saves, foreign-Family
refusal and revoked-session startup/fresh MFA recovery. No QA bridge or store
mutation is used to read or change application state.

The response audit correlates four specific read-only preference/feature RPCs
with a confirmed global logout, hashed original session identity and request
ordering. Only their post-revocation 403 responses are expected. Writes, new
sessions, failures before logout and unconfirmed/local logout remain unexpected.
The classifier has separate fail-closed Node tests. No tokens are recorded in
the proof and no source response is rewritten.

This is a local candidate qualification, not a deployed release. Worker
lifecycle, hosted acceptance, physical/native clients, all unlisted roles/paths
and complete offline readiness retain separate gates. All providers, web
sockets and service workers are blocked. Failure diagnostics are private;
credential payloads and only owned RAM services are cleaned. Never deploy the
probe artifacts or prune retained Docker resources to run it.
