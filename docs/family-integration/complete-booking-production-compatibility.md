# Complete bookings and the retained production client

B02e4b2 tests the complete booking candidate with the unchanged schema210 website
last qualified for production: source `80ec204`, profile
`primary-complete-planner-production-v1`, Cloudflare version `6203bbd3`.
The complete 3,799-file asset manifest and entry bundle are independently pinned.
The old application is served from retained bytes, with no bundle patch or rebuild.

The test uses ordinary App startup for both versions, one logical site/source,
real local password/MFA sessions and source/account-owned browser databases.
Only the anonymous gateway-key lookup is translated to the owned fixture.
Successful business responses and user JWTs are forwarded unchanged. Providers,
sockets and service workers are blocked rather than replaced with invented data.

The release boundary requires these behaviors:

- Warm and cold older clients must preserve schema15 hotel, schema17 conversion
  and schema18 review originals and every corresponding journal entry.
- Reconnect, actual retained-work export and cache controls must preserve the
  original fields, scope, identity, timestamps, checksums and cancellation intent.
- Older clients must not send newer booking save, review or cancellation commands.
- Actual old-client global sign-out must revoke the real Auth session while
  retaining opaque work. The old token must fail at the existing backend guard.
- Successor MFA must recover the exact original. Unknown work from an earlier
  sign-in cannot execute; the actor may inspect it or explicitly cancel it.
- A cancelled unsent conversion must stay unapplied. An already committed hotel
  edit or approval must remain committed even when its uncertain client attempts
  cancellation. Repeating an outcome lookup must not repeat the business decision.
- Empty queues do not make terminal v9 archives disposable. Old startup, export,
  cache controls and sign-out must preserve that history for the candidate.

All originals and cancellation intents come from actual native controls.
The browser fixture only reads IndexedDB to compare complete snapshots. Export
checks use the old application's real downloaded JSON. An independent operator
audit binds every exported original to the active user, Person, Family, Trip and
source without changing its earlier session scope. The qualifier freezes
source, operator and compiled input bytes, compares the exact prior manifest at
both ends, verifies existing database bodies/ACLs and checks owned-service cleanup.
The baseline schema231 migrations are replayed only on an owned RAM restore.
No new backend migration is required merely to test this compatibility boundary.

B02e4c follows successful compatibility acceptance: fresh recovery/cutover capture,
rollback and frozen source/artifact preparation. B02e4d owns exact artifact and
hosted acceptance followed by controlled rollout. These local checks do not admit
an unqualified production artifact or prove service-worker/official-app behavior.
TREK v5.2.2 remains deferred.
