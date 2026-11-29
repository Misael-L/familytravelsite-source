# Deferred TREK v5.2.2 upgrade

The preferred deferred target is **v5.2.2**, pinned to `a4446f16bed419279182f02a2684d737cdb01b2e`. Current Family baseline closure remains first: S08c recovery/staging, the remaining security release gates and B01–B12. Inspection of the new release does not resume upgrade implementation.

The [release](https://github.com/liketrek/TREK/releases/tag/v5.2.2) was published on November 28, 2026. The [v5.2.1 comparison](https://github.com/liketrek/TREK/compare/v5.2.1...v5.2.2) contains 99 commits. A complete local Git diff has 418 changed paths, 11,779 additions and 2,859 deletions with rename detection disabled. GitHub's connector summary stopped at 300 files; the local tag fetch and complete diff supplied the remaining inventory. Targeted implementation and test diffs were inspected; no exhaustive code audit or upgraded-candidate test result is claimed.

The [assessment](evidence/trek-522/release-delta-assessment.json) records the tag/commit identity, source blob IDs, complete comparison hashes and a disposition/acceptance check for **all 32 release-note entries**. These map into the existing 79 chunks; there is no extra release phase to complete merely for version alignment. The existing delivery-plan and canvas filenames remain stable so their links continue working.

## Sequence when the upgrade resumes

1. After B12 closure and owner resume, create a fresh `codex/` integration branch from the completed Family baseline and merge the pinned v5.2.2 commit directly. Its ancestry includes v5.2.1.
2. Resolve conflicts and build the actual upgraded client/shared code, preserving Family adapters, Auth, schema, imported provenance and the selected MapLibre-only distribution.
3. Compare the resulting visible UI and API contracts with admitted Family readers/commands. Design only the schema, permissions, jobs and services those concrete gaps require.
4. Verify browser flows, then official-app connection and native flows against that actual build. Qualify recovery, source companion, staged deployment and rollback before activation.

The old `codex/trek-v5.2.1-family-reconcile` worktree remains parked with 98 unresolved files. Seventeen of those paths change again in v5.2.2. It is a reference checkpoint, not an instruction to finish an older merge first. No v5.2.2 merge was attempted, so its conflict count is unknown.

## Changes that affect Family delivery

- **Phone and official app:** native login/boot continuity, device language, notch-safe photo/file viewers, directions from addresses, Past booking sections, cross-day stop moves, journal read-before-edit and photo ordering, consistent stop numbering, map-link share intake and visible offline snapshot age. Android shell/inset changes also require a compatible official binary; a website deployment alone cannot update the installed app.
- **Planner, maps and Collections:** persisted route geometry with a separate time-bounded routing fallback, nonoverlapping day/overview cards, bounded tour dropdowns, linked walk-stop details and saved-place notes separate from description. Reuse the selected MapLibre/Leaflet route and stable Family UUIDs/assignment identities.
- **Bookings, files and exports:** retain confirmed status consistently through document/mail/assistant import, describe automatic expense creation accurately, render note Markdown through the sanitized PDF pipeline and use the authorized offline file cache after a stalled network wait. Received HTTP denials must remain errors.
- **Assistant and services:** bound offered tool groups to provider limits, preserve valid Anthropic follow-up/retry context, and handle the forecast/climate day boundary in the actual Family service path. These stock-server behaviors need Family implementations when their features are delivered.
- **Dependencies and settings:** qualify react-dropzone 20 paste/drag behavior, msw 3, Node type changes and serialized setting save/reset. The stock Express/Nest/MikroORM/SQLite upgrades do not create a new server requirement for our Cloudflare deployment.

## Supabase and session boundaries

The two new upstream startup migrations add `user_sessions.oidc_sid` with an index and `password_reset_tokens.email`. They belong to TREK's own Auth implementation. **Do not run them against the Family schema or modify Supabase-managed Auth tables to imitate them.** Current Family login/recovery uses Supabase Auth and current live invalidation uses Supabase Postgres Changes through the Family bridge.

The relevant behavior remains an acceptance requirement: old reset links must not retain inappropriate authority; open live channels/refetches must respect access/session retirement; native/MCP codes must fail after their issuing session ends. Review active Family recovery/Realtime paths through S03/S04/S08; qualify code redemption when A03/A04/E01 implement it. Upstream Node advisories alone do not establish a deployed Family vulnerability.

If Family OIDC is configured later, design verified provider logout and provider-session binding against the actual Family session authority. Define any needed normalized relation, constraints, retention and transactional invalidation in R03 rather than creating a parallel token authority. There is no new Family DDL in this inspection.

## Deployment-only items

Helm `extraObjects` and TREK's `TREK_DB_URL` PostgreSQL client-certificate support are not applicable to current Cloudflare/Supabase hosting. They do not require a certificate purchase or installation on the user's phone. Keep upstream provenance and revisit only if the deployment architecture changes.

The official signed APK distribution is upstream information for help/app acceptance, not a custom Android build/signing task. Qualify device/provider availability before promising push without Google Play services.

Only the public tag fetch, assessment and plan changed in this batch. No application merge, dependency update, hosted schema/configuration change, website deployment or parked-worktree edit occurred. **Next active work remains S08c.**
