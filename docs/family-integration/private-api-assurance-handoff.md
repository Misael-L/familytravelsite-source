# S04 private API assurance, approval ordering and core commands

This batch is qualified locally and has not been applied to production. It builds on the preceding session/profile correction; the remaining release gates stay open.

## Problems and resulting behavior

A real local password-only parent session could call the older administrative identity reader before completing MFA. The caller's Family role was checked, but not its assurance. The baseline failure was reproduced only with synthetic local accounts. Read-only inspection confirmed the corresponding hosted helper definitions.

Migration `20261127053613_family_private_api_assurance.sql` enforces caller assurance before authenticated Data API work. Parents, patriarchs and super administrators need verified TOTP and AAL2; other roles retain the existing optional-MFA policy. At the S04 stage, two explicit startup/public entry points were exempted: `get_my_auth_bootstrap` and `submit_access_request`, still requiring a current authenticated session. The S05 forward migration below removes the unused request exemption, leaving bootstrap alone. GoTrue enrollment/challenge/verification remains outside this Data API hook. HTTP header spoofing cannot select an exempt request path.

JWT assurance must match the live Auth session's assurance. Old AAL1 tokens stop working after an upgrade, and an AAL2 token cannot outlive a lower-assurance session. Normal refresh after real TOTP verification succeeds. The hosted read-only compatibility check found no sessions with null assurance. No session or account data is rewritten.

Shared Family review/head/membership/capability helpers now require private assurance before returning authority. Direct SQL role tests therefore exercise the boundary independently of PostgREST's request hook. Profile RLS also checks caller assurance, because Storage/Realtime do not execute the Data API hook. Bootstrap still returns this caller's minimum gate snapshot for enrollment, challenge and suspended/pending-account handling.

The deployed approval Edge Function, version 5, matches the imported baseline apart from trailing newlines. It could read a caller's own access request and send an Auth invitation before finalization checked approval permission. The local correction asks the caller's RPC for the exact `family.members.manage` capability before the invitation. A failed, absent or non-boolean result denies the action. Invalid Family roles are rejected before any invitation. Finalization retains its own authorization check. No real invitation, email or production account was created during verification.

## Evidence

- All 188 migrations reconstruct on the pinned local PostgreSQL/CLI versions. The original 186 migrations and prior forward migration remain unchanged.
- 110 SQL checks: the retained profile/session matrix plus a seven-actor administrative matrix covering patriarch, parent, child, guest, foreign Family, suspended parent and super administrator; direct role checks, valid membership updates, MFA startup, profile RLS and assurance changes.
- 40 real local API checks: password login, GET/POST bootstrap, blocked private calls before MFA, real TOTP, token refresh, old-token rejection, normal profile edits, logout, bans and preserved public request validation.
- 30 trip/planner regressions plus the retained concurrency/capacity observations pass on schema 188.
- All 38 Edge Function tests and 49 client Auth/store continuation unit tests pass. The new approval handler test exercises the real SDK through a closed in-memory HTTP transport and verifies invitation/finalization ordering for denied, malformed, failed and allowed authority results.
- Sixteen local-workflow/import safety tests pass. The immutable import verifier now supports an explicitly hashed local Edge patch without requiring Git history in the extracted source.
- Local database security advisors and function lint pass. Typed interfaces are unchanged; schema generation is separately checked using the task-owned Docker network.

Named checks, source hashes, catalog facts and release limitations are recorded in `evidence/trek-521/s04-private-api-assurance.json`. Local test accounts are synthetic; source tests use reserved invalid-domain addresses. Runtime keys/tokens stay outside Git.

## Core command qualification

The guarded runner now has a `commands` action. Its 120 real Auth/Data API acceptance checks pass on schema 188. This batch adds verification and runner support; it adds no migration or application behavior change. The tested command paths already enforce the expected boundaries after the staged session/assurance corrections.

The matrix uses two isolated Families with a TOTP-verified patriarch in each, a child traveler and a read-only guest. It exercises legitimate trip creation and duplication, planner creation, location/visit forms, visit arrangement, calendar append, task writes, packing and Trip Trash/restore. Exact retries return the original result without new business rows or revisions. Denied and conflicting calls compare a digest of every table in `public` and `family_auth`, including receipts and audit rows, to verify no changes remain.

Foreign-Family reads and writes, read-only edits, changed permissions, suspended membership, retired sessions and trashed trips fail closed. Losing direct authority blocks replay of previously saved planner, task and packing operations. Schedule edit permission alone does not grant calendar metadata permission. Forged actor scope, stale arrangement observation, changed copy intent and a stale packing lifecycle conflict without writes.

Personal packing is hidden from peers through both the packing RPC and table RLS. Peers cannot retrieve another actor's saved packing result. Personal draft notes stay outside other members' published views. Copying a trip retains common packing and excludes personal packing and private planning notes; an old copy receipt cannot bypass an unavailable source trip.

The final receipt is `evidence/trek-521/s04-command-boundaries.json`. Sixteen local workflow/import safety tests pass, including rejection of unsafe state before the new action reaches Docker. All synthetic accounts were globally signed out, their sessions removed and the accounts banned. The owned stack and network were then stopped without retaining a database backup. Immutable operation history was respected; no receipts were deleted to force Auth account deletion.

## S05 invitation submission and notification limits

Source inspection found one website caller of `submit_access_request`: `inviteFamilyMember` in the Admin adapter. The blocked-access page offers sign-out and return-to-login, with no anonymous submission form. Migration `20261127062547_family_invitation_request_boundary.sql` therefore removes anonymous execution and requires a current private session with the exact `family.members.manage` capability. Default reviewer authority still works, as does a configured patriarch-only policy. A public self-service form would require a separately designed submission/verification path; it must not regrant this invitation function to anonymous callers.

The command retains its existing parameters and UUID result. It requires an explicit Family and bounds raw email to 254 bytes, display name to 100 characters/400 bytes, and relation note to 2000 characters/8000 bytes. Email whitespace and control characters in names are rejected; nullable notes still work. A normalized pending duplicate returns the original UUID without replacing its text, creating a new request or repeating notification emission. The unique pending-email index is now scoped to its Family, matching the membership model and preventing a pending invitation in one Family from blocking another.

New requests are limited to 10 per Family in the rolling hour and 50 pending requests. A short Family row lock serializes the duplicate and budget decision, including simultaneous submissions. The indexed, capped counts use existing request history, with no separate unbounded rate-log table and no dependence on caller-supplied IP headers. Duplicate retries remain available at capacity. Limits return HTTP 429; elapsed hourly windows and review of pending requests free the relevant capacity. Notification recipients and preferences remain intact: the request cap bounds new event emission, rather than silently dropping reviewers.

Browser mutation grants on `access_requests` are revoked so clients cannot backdate or delete history to reset the budget. The existing approval/denial commands and trusted service-role updates remain usable. Bootstrap is now the sole authenticated MFA-startup exception. Neither this migration nor its tests creates an Auth invitation or sends email.

On reconstructed schema 189, 76 real invitation acceptance checks pass, including 12 concurrent retries committing once and eight competing new requests admitting exactly the last available hourly slot. The 110 SQL, 40 Auth/API, 120 core command, 30 trip/calendar and retained concurrency checks also pass. Ten targeted Admin session/invitation UI tests and all 38 Edge Function tests pass; 56 unrelated UI tests were deselected by the targeted run. Sixteen local workflow/import safety tests pass. Local security advisors and SQL function lint are clean; generated API types are unchanged. The named receipt, hashes and catalog facts are in `evidence/trek-521/s05-invitation-boundaries.json`.

## Remaining work

S04 is locally qualified for the prioritized administrative and core command paths; this is not a claim that all 246 hosted callable definer functions were individually audited. Additional feature commands require targeted qualification in their own delivery chunks. S05 is locally qualified for the invite-only website flow. Private file/share boundaries are next in S06. Hosted Auth management/operator settings, private backend licensing/publication, and recovery/staging/production qualification also remain open.

At release, apply the recorded forward migrations in order, including later security batches, and deploy the matching functions identified in the current delivery ledger. The website's existing private sign-in gate remains in place. A rollback must not restore the former broad profile grant, invitation-before-authorization ordering or anonymous invitation submission. No production changes were made during these local batches. The subsequent file batch is recorded in `private-files-security-handoff.md`.
