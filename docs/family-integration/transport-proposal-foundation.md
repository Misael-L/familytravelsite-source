# B02g4a — complete transport proposal foundation

The closed backend and standalone client contract are locally qualified. Implementation commit: `c9d2dab30` (full identity in the evidence file). B02g4 remains in progress; B02g4b native integration comes next. Production is still schema240 and the previously released Cloudflare/source pair. No website build, publication, Edge update or hosted database call was performed.

## Data model and behavior

`family.booking-unit.v7` represents a complete create or update: explicit Direct/Propose publication, immutable operation and booking identities, private actor/source scope, Trip/state/roster observations, full transport document and sorted Person allocations. It reuses the booking-unit operation/resolution/review-cancellation ledger. Published header, endpoints, legs, schedules, clock events and traveler allocations stay in their existing normalized relations; the ledger JSON records the exact submitted intent rather than serving as mutable route storage.

Propose writes only the immutable proposal. Approval checks the current complete observation and publishes the document and allocations atomically as the actual reviewer. Rejection and withdrawal preserve history. Numbered itinerary days remain undated; explicit named-zone clocks, optional offsets and microseconds use the existing transport validators. Unsupported automated transit and unqualified companions are refused rather than partially saved.

Submission verifies current authority for the explicitly chosen publication before returning a cached result. Review verifies current Direct authority before returning its cached result. A resolved proposal now refuses another submission and requires its final outcome to be read; the rehearsal caught and fixed a stale “proposed” replay after withdrawal. Recovery can inspect an earlier sign-in without rewriting or redispatching that original. Selected People and Trip traveler rows remain locked through validation. Creation identities cannot be claimed by another v7 operation or an older root writer.

Older `family.transport-document-command.v1` originals retain their protocol and recovery path. Legacy booking review listing preserves its prior implementation behind a private adapter and excludes v7. Legacy review dispatch refuses v7; legacy ordinary review and manual transport v1 saves were tested successfully.

## Closed migration and rollback

- Candidate: `supabase/migrations/20261204164613_family_transport_proposal_units.sql`.
- Rollback: `supabase/rollback_family_transport_proposal_units.sql`.
- Local candidate count: 241 migrations; hosted baseline remains 240.
- Six new public v7 RPCs and all new private helpers are revoked from API roles. The local fixture temporarily grants the public calls for qualification, then revokes them. This migration does not admit the feature to users.
- One partial unique ledger index and one root identity guard are added. No new business, proposal or permission tables are needed.
- Rollback is for the pre-admission state: it restores the prior functions/trigger/constraint before any retained v7 original exists. Once an original has been retained, rollback refuses with `55000`; do not delete history to make it pass. The migration-history marker is the release operator’s separate responsibility.

A fresh owned fixture passed 33 real SQL/Auth/TOTP/PostgREST checks through 172 HTTP calls. The checks include forced migration failure, exact prewrite rollback, Direct/Propose create and edit, approval/rejection/withdrawal, stale and malformed refusal without partial mutation, identity races, unknown cancellation, reviewer cancellation, current authority, earlier sign-in recovery, roster locking, old protocol compatibility and private access. Before/after Supabase CLI advisors reported no new findings. Only nonce-owned temporary services were removed, and the retained source database was left untouched.

The 940-test client regression selection includes 34 new contract cases against sanitized responses from that database rehearsal. Client TypeScript and targeted lint passed. No new browser acceptance is claimed for this backend/contract unit.

## Reproduce locally

The fixture entry point refuses hosted/linked projects. It accepts the existing verified schema187 local source-state receipt, clones only its schema/reference setup into fresh owned services, upgrades the clone to schema240 and runs the candidate as schema241. Auth users and Families are synthetic. The chosen stage must be new and under `/private/tmp`.

```sh
python3 supabase/tests/transport_proposal_units.py \
  --source-state /private/tmp/family-delivery-source187-recovered-20261130/.family-delivery-local.json \
  --stage /private/tmp/family-transport-proposals-fresh
```

Local proof: `/private/tmp/family-b02g4a-transport-20261204/proof.json`. Reviewed evidence: `docs/family-integration/evidence/trek-521/b02g4a-transport-proposals.json`. Earlier failed harness attempts remain separately recorded in that private stage. The full local source/evidence checkpoint is appended to the existing approved backup generation; it is not a new hosted database or media capture.

## Next: B02g4b

Connect the complete v7 context to explicit native Direct/Propose controls. Add distinct v7 original envelopes to the retained queue/archive and verify cold reopen, lost replies, current-session revalidation, cancellation and coherent refresh. Integrate transport import draft binding and the native review host with complete proposed/current document, per-leg clocks and Person allocation display. Do not reinterpret older v1 originals, widen their receipts or automatically transplant old drafts into new operation identities.

`transportProposalContract.ts` is standalone. The existing booking/review dispatch unions, `transportNativePort.ts`, `applicationHandler.ts` and `bookingImportAvailability.ts` remain unchanged. A later qualified admission migration and full application acceptance are required before granting v7 RPCs or changing public controls. General automation/governance remains B02g4c; requested file/cost/stay companions and B02g5 full retained desktop/phone/hosted release checks remain necessary. Unconfigured AI/providers stay unavailable. TREK v5.2.2 remains deferred.
