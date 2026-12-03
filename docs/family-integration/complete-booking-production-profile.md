# Complete booking production profile

B02e4c1 gives the complete booking implementation a separate production
selection: `primary-complete-booking-production-v1`. Choosing it requires the
same approved HTTPS source and exact production site as the qualified candidate.
Mixed qualification flags are refused. Existing production, fallback and preview
selections retain their current behavior; adding this profile does not enable it
on any deployed website.

The production selector composes the complete planner and all ten existing
booking switches together. Database native-controls declarations remain required.
The exact booking RPC/route envelope checks are shared with the candidate;
unknown versions, malformed envelopes and raw table/file access remain refused.
There is no second booking implementation and no new database migration.

The candidate-only helper remains false for the production profile. Public build
configuration accepts the new profile only with the approved primary source/key
pair. Unit checks cover source/site commitments, marker combinations, unchanged
older selections and all historical SDK contract versions.

The local browser qualifier builds ordinary index/main/App with the real release
build checks enabled and verifies the emitted public configuration and release
descriptor. It runs native authorship/review and the full independently pinned
production210 compatibility matrix on owned schema231 Auth/TOTP/PostgREST.
Credentials remain runtime-only. It checks actual older-client downloads and
global revocation as well as exact retained originals and journals, with no
successful business response replacement. The prior 3,799-file artifact is
verified before and after. Existing database function bodies and ACLs must remain
unchanged and local advisor findings must not increase.

The release-shaped test build is not the final published artifact. B02e4c2 owns
fresh recovery/cutover capture and rollback preparation. B02e4c3 owns the final
frozen website source, operational packet and artifact. B02e4d then owns exact
artifact and hosted acceptance before controlled rollout. Production remains at
its last-qualified schema210 boundary, with schema231 and 21 pending migrations
local. TREK v5.2.2 remains deferred.
