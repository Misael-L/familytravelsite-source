# B04b3c3d1 — owned financial services and browser modules

This checkpoint qualifies real local Auth/API/export services and repairs a
commit-time expense integrity failure. B04b3c3d remains in progress. Continue
with B04b3c3d2 complete selected-planner recovery and competing browser tabs.
Production remains schema252 / Cloudflare `ba5c7ff6`; seven financial migrations
253–259 remain uninstalled. No hosted SQL, Auth, Edge, grants, QA, source
publication or website activation changed. TREK v5.2.2 remains deferred.

## Priority integrity repair

The first real PostgREST save on schema258 returned HTTP403 / SQLSTATE42501:
the deferred expense constraint could not execute its private aggregate validator.
Earlier SQL tests ran the transaction as the migration owner, hiding this issue.
PostgREST commits after the business definer has returned to `authenticated`;
the invoker constraint therefore inherited the caller's deliberately limited rights.

Migration259 preserves the trigger's OID and five deferred constraint registrations.
Its fixed-context trigger runs integrity checks as the existing table owner,
without exposing the validator or financial tables to application roles. It accepts
only the five registered public expense relations, exact trigger name, AFTER ROW
events and no arguments, with a fixed catalog search path and qualified references.
The constraint has no actor or mutable authority parameters and cannot serve as a
business mutation API. Current session, MFA, Family and financial permissions
remain checked by the existing command functions; normal editor admission stays
false. This is an integrity execution boundary, independent of caller RLS visibility.

The predecessor source/authority and registrations are pinned. A private installation
record preserves the prior definition and marks the first successful validation.
Failed installation is atomic; exact unused rollback restores the prior routine
and ledger, and reapplication passes. Rollback refuses a used generation or altered
routine authority. Unbalanced graphs and attachment to a different relation still
fail. Migration and definer execution are tested with a non-superuser owner.

## Actual services and exact delivery

The fixture restores schema and static metadata only. No original Family, Auth or
media records are imported. All new actors, sessions, expenses and objects are
synthetic; existing Docker resources and retained data remain protected. Eight
specific RPC grants are temporary fixture permissions. No admission response or
command definition is modified to fabricate editor eligibility. These grants are
removed and the complete function definitions/owners/ACL catalog matches the
repaired baseline before teardown.

Real password/TOTP GoTrue sessions exercise PostgREST direct commands, proposals,
approval/rejection, cancellation, exact retry and successor inspection. A signed-out
token and suspended member lose access; a successor can inspect an original but
cannot dispatch it. Anonymous, low-assurance, foreign-Family and child-direct requests
are refused. The fixed transaction commits exact amounts beyond JavaScript's safe
integer range without losing a minor unit.

The actual dispatcher and download signer are compiled offline from their committed
source with the pinned SDK, then run against real local REST and Storage. The
requester downloads the completed version2 artifact; its actual bytes match the
recorded length and SHA256. Historical precision survives a catalog exponent change,
normalized ticket items/participants remain complete, and private rejected proposal
content is omitted from another author's export. Another authorized export manager
cannot list or sign this requester-owned job. Raw Storage reads remain refused.

The signer is rechecked after global sign-out. Previously issued signed URLs remain
bearer capabilities until expiry; logout is not claimed to revoke an existing URL.
No signed URL, credentials, artifact data or session token enters the public evidence.

## Browser scope and remaining work

The 18 desktop/phone checks use actual browser SDK, RPC, command client and export
reader code, with real password/TOTP sessions. They cover successor outcome reads,
closed native dispatch before save HTTP, exact/frozen downloaded data, rejection of
numeric minor units, signed artifact bytes and an in-flight host-context change.
They are module-harness checks, not acceptance of the normal App or complete planner.

B04b3c3d2 must connect the actual selected-Trip caller and complete cohort publisher
to these services, reconcile the existing fixed local source/profile settings,
and exercise cold retained-original discovery, real IndexedDB/Web Locks competition,
account/source/session/Trip changes and failed publication. Do not infer parent or
complete Costs acceptance from this checkpoint. B04c–e receipts/FX, settlements,
full product checks and paired release remain later work.

All 66 service assertions and 18 browser checks pass. Global sign-out leaves zero
local Auth sessions. Owned Node/Chromium groups, RAM services, network and temporary
credential files are retired with their existing exact ownership guards. The receipt
binds the tested code; this is not a new full-data or managed-platform restore.
No outside-chat action is needed for the next local work.
