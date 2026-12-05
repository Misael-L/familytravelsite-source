# B02g4b1 — retained transport save and review engines

The v7 candidate now connects the existing API adapter, original-operation queue/archive, cold recovery and observed form/review engines. The website controls and native import binding are still separate work. No hosted service or production configuration changed.

## Qualified behavior

The new `bookingUnitDispatch.ts` and `bookingUnitReviewDispatch.ts` select the complete v7 contracts without widening the historical v1–v6 form/review grammars. Save/outcome/cancel/context and review/view endpoints bind the current actor, source, Trip and sign-in through the existing handler fences. v7 review recovery calls its dedicated v7 outcome RPC; older generations retain their original endpoints. The asynchronous context helper stays within the request error boundary, including malformed requests.

v7 save rows use queue stamp **21**, and review rows use **22**. Stamp19 remains owned by lifecycle work; historical stamps retain their prior meaning. Generic legacy flushers keep these originals opaque. Desired documents, publication choices, traveler allocations, review hashes, operation identities and author booking identities are retained before dispatch. Cold recovery checks the original outcome before retrying. Unknown cancellation is durably armed first; proposal withdrawal and review-attempt cancellation remain distinct. Earlier sign-ins may check/cancel but cannot redispatch an original. Parent history and previous wire formats remain unchanged.

`openObservedTransportProposal` opens current create/update context and requires an explicit allowed publication plus complete document and sorted roster allocations. `openObservedTransportProposalReview` binds a decision to its internally held full proposal view; changing its display clone cannot change the retained review hash or author identity. Both freeze their first original, join matching concurrent submissions, refuse later edits, enforce private lifetime fences and refresh the coherent Trip after a durable result. Propose returns a proposal result without expecting an unpublished booking row. A failed refresh can be retried through the same original without resubmission.

Both engines require server native admission by default. Tests explicitly opt into the closed local candidate with `requireNativeControls: false`; startup does not install these engines. Old transport-document originals retain v1 recovery. Existing legacy import bindings explicitly refuse v7 rather than partially adopting its document or allocations.

The v7 handler permits the bounded larger complete transport envelope while retaining the old ordinary request limit. A 31-leg document larger than 256KiB passed both the retained client path and real SQL round trip. The old test gateway has a 256KiB request cap; the final owned HTTP tests use the nonce-owned PostgREST loopback port directly with real Auth/TOTP tokens. Application and database validation remain in place. There is no hosted request or production limit change.

## Verification and operational boundary

The regression selection passed 1,046 client tests in 37 files, including 30 new recovery/engine checks. Seven additional owned-local HTTP tests exercised real SQL, Auth/TOTP, PostgREST, both API handlers, native engines, original queues and archive recovery: Direct create/edit, Propose then approve, withdrawal, lost save/review replies and a large complete route. Temporary v7 grants were revoked. Only nonce-owned temporary services were removed; private test credentials were deleted and the retained source database was unchanged. These are local engine tests, not browser or actual-production acceptance.

The closed migration/rollback from B02g4a is unchanged. No new migration, Edge update, IndexedDB migration, dependency change, website build or publication is part of this unit. Production remains the prior schema240 Cloudflare release; the candidate adds the already-qualified closed transport migration locally. B02g4a contains the database rollback/advisor qualification; this client batch does not claim a new hosted advisor scan.

Local qualification stage: `/private/tmp/family-b02g4b1-transport-20261204`. `live-client.py` creates the owned fixture, runs `transportProposalLocalHTTP.test.ts`, revokes grants and cleans up. Without its private runtime fixture environment, the optional HTTP file skips its tests. The normal regression selection excludes that file; the separate local HTTP report must pass all seven cases without skips. Failed preparatory attempts remain separately recorded. Exact source/export validation and preservation receipts accompany this handover on the approved backup generation.

## Next: B02g4b2 and B02g4b3

B02g4b2 connects visible desktop/phone transport controls and a full transport review host to these engines. Keep legacy conversion/document forms and recovery separate. Show explicit allowed Direct/Propose choice, roster allocations and clear proposed versus published results. Check the review read metadata before building UI: the present closed v7 view has complete documents/current states, but no day/roster labels or shared revision. Qualify a coherent read contract with the required day/Person display metadata rather than showing UUIDs or joining an unversioned snapshot. No user action is needed to prepare that repair locally.

B02g4b3 connects v7 to native import context/draft/confirmation/binding and retained terminal continuation. Preserve v1 transport imports and all previous binding readers. Never silently carry an old document-only original into v7 or drop requested file, cost or stay companions. Then complete B02g4c general automation/governance and B02g5 full application/hosted release qualification, with required B02h/B03/B04 companions. A later admission migration, candidate build/source publication and deployment remain necessary. TREK v5.2.2 stays deferred.

Implementation: `457176d32e5ec7f259121723f696961cc0fcaaf3`. Evidence: `docs/family-integration/evidence/trek-521/b02g4b1-transport-native-engines.json`.
