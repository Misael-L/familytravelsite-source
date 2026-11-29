# S03/S04 session and profile boundary

This is a locally qualified forward migration, not a production security closure. The hosted website and schema have not been changed by this batch.

## Findings and correction

The hosted `profiles` table grants authenticated users table-level UPDATE. Its own-row policy therefore permits editing the server-owned `is_super_admin` field. This was reproduced only with synthetic fixtures in the disposable database after matching the observed hosted grant. The reconstruction's original grants differ from hosted defaults, so a test using reconstructed grants alone would have missed it.

Migration `20261127043658_family_security_session_and_profile_boundary.sql` replaces broad client grants with SELECT and UPDATE of `display_name`, `avatar_url` and `preferred_time_zone`. An invoker trigger protects identity, authority and creation timestamps even if a later migration accidentally widens UPDATE. Normal preference edits, including an existing administrator's own preferences, remain supported. Server-side profile management retains explicit service-role grants. No account roles or stored profile values are rewritten.

The existing current-session predicate now also rejects banned/deleted Auth users. Private Family/caller assurance uses it, profile RLS requires it, and existing session-checked commands inherit the strengthened check. Auth bootstrap continues to support MFA enrollment/challenge while rejecting retired sessions.

An invoker pre-request hook rejects retired authenticated sessions before every Data API endpoint. A separate authenticated-role branch preserves anonymous routes without giving `anon` access to `family_auth`. Real HTTP tests caught a draft regression that a reused SQL plan masked; the final candidate preserves anonymous access-request validation. The migration refuses to replace a different existing request hook without explicit composition.

The Data API hook does not govern Storage or Realtime. Those products receive the strengthened checks where their RLS policies already use private/caller assurance. Full file/share/Edge Function coverage remains S06; this batch does not certify it. Seven existing invoker functions receive fixed search paths. The hosted-only RLS event trigger loses unnecessary client EXECUTE when present; its absence in local reconstruction is supported.

## Verification

The full 187-migration history reconstructed successfully using PostgreSQL `17.12.0.000` and CLI `2.109.1`. The original 186 migration files remain byte-identical. A forward registry pins the new source separately; generated types add only the request-hook RPC.

- 70 SQL acceptance checks: profile preferences and authority protection, accidental broad-grant protection, Family isolation, suspended membership, reviewer MFA, missing/malformed/foreign/removed/expired sessions, banned/deleted users, anonymous boundaries and service-role management.
- 28 real local API checks: password login, genuine TOTP enrollment/challenge/verification, profile saves, administrator-column rejection, global logout with old-token rejection, banned-user rejection, anonymous request validation and synthetic-account cleanup.
- 30 trip/planner checks plus eight concurrency/capacity observations: New Trip/retry/currency, undated numbered days, copy, assignment of dates without changing IDs, notes, visits, recovery and conflicting edits. The 3,660-day capacity case also commits successfully in a named disposable clone.
- Local security advisor reports no issues; database function lint passes at error level. These checks do not inspect hosted Auth configuration or replace review of intentional callable functions.
- Actual database/API bindings were `127.0.0.1`; the SQL and API suites passed again after restricting those ports. No synthetic Auth users remained. Owned rehearsal stacks were stopped after evidence capture.

`evidence/trek-521/s03-session-profile-security.json` records the named checks, source hash, sanitized catalog and remaining work. Reproduce using the guarded workflow's `prepare`, `start`, `security`, `verify`, `types` and `stop` actions. Do not run fixture SQL against a hosted or operator database.

## Work before production

S03 still needs the hosted password/recovery, redirect, lifetime and rate-limit configuration inventory and operator-account security disposition. The public Auth settings confirm invite-only email authentication with anonymous/social sign-in disabled, but do not expose all management settings. Leaked-password protection was reported disabled and is not changed here.

S04 remains open for the rest of the callable-command/role review. S05 anonymous access-request abuse limits, S06 file/share checks, S07 private backend source-publication review and S08 recovery/release qualification precede the production batch. Re-read hosted grants, hook configuration and migration head before applying the candidate. Preserve the strengthened security boundaries during rollback; do not restore a broad profile UPDATE grant as an application rollback shortcut.

The full source-archive scan exposed test-only backend URLs and unnecessary project-reference metadata in the preceding security batch. The fixtures now use reserved invalid-domain addresses, the wildcard-denial assertion retains its meaning, and the evidence references the approved deployment configuration. The unchanged scanner passes all 17,060 archive files. This does not close the private-backend licensing/publication review.

All 26 desktop/phone browser checks and four header unit tests passed again after fixture cleanup. Phone coverage is Chromium emulation, not official-app/device qualification.
